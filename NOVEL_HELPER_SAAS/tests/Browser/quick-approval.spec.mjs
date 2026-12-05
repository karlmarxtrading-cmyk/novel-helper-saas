import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { BASE, ROOT, MAILBOX, env } from './env.mjs'

function fixture(...args) {
  return JSON.parse(execFileSync(process.env.PHP_BINARY || 'php', ['tests/Browser/approval-fixture.php', ...args],
    { cwd: ROOT, env: {...process.env,...env}, encoding:'utf8' }))
}
async function signIn(page, email, password) {
  await page.goto('/login')
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(password)
  await page.getByRole('button', {name:'Masuk'}).click()
}
for (const [role, surface, width, javascript] of [
  ['admin','queue',1440,true], ['owner','detail',1440,false],
  ['owner','queue',390,false], ['admin','detail',390,true],
]) {
  test(`${role} approves from ${surface} at ${width}px with JavaScript ${javascript ? 'on' : 'off'}`, async ({browser}, info) => {
    const data = fixture(role)
    const viewport = {width, height:width===390 ? 844 : 900}
    const context = await browser.newContext({baseURL:BASE, javaScriptEnabled:javascript, viewport})
    const customer = await browser.newContext({baseURL:BASE, viewport})
    try {
      const staff = await context.newPage(), buyer = await customer.newPage()
      await signIn(buyer,data.buyer,data.password)
      await expect(buyer.getByTestId('tier')).toHaveText('Free')
      await signIn(staff,data.staff,data.password)
      await expect(staff).toHaveURL(/\/mfa\/challenge$/)
      await staff.locator('#code').fill(data.code)
      await staff.getByRole('button',{name:'Lanjut'}).click()
      await expect(staff).toHaveURL(/\/admin\/?$/)
      const detail = '/admin/payments/' + data.reference
      const src = surface==='queue' ? '/admin/payments?q='+data.reference+'&status=all' : detail
      await staff.goto(src)
      const button = staff.getByRole('button',{name:'Setujui permintaan '+data.reference})
      await expect(button).toBeVisible()
      expect(await staff.locator('dialog[open], #review-approve, input[name=bank_reference], input[name=received_at], input[name=account_checked]').count()).toBe(0)
      expect(await staff.locator('html').evaluate(e=>e.scrollWidth <= innerWidth)).toBe(true)
      expect((await staff.request.post(detail+'/approve',{form:{}})).status()).toBe(419)
      expect(fixture('inspect',data.reference).grants).toBe(0)
      const screen = async (label, page = staff) => {
        const dir=process.env.NH_QA_SCREENSHOTS || info.outputDir
        fs.mkdirSync(dir,{recursive:true})
        await page.screenshot({path:path.join(dir,`${role}-${surface}-${width}-${label}.png`),fullPage:true})
      }
      await screen('before')
      const posts=[], dialogs=[]
      staff.on('request', req => { if(req.method()==='POST') posts.push(new URL(req.url()).pathname) })
      staff.on('dialog', async dlg=>{dialogs.push(dlg.type()); await dlg.dismiss()})
      if (role==='owner' && surface==='detail') {
        for (let i = 0; i < 60 && !await button.evaluate(el => el === document.activeElement); i++) {
          await staff.keyboard.press('Tab')
        }
        await expect(button).toBeFocused()
        await staff.keyboard.press('Enter')
      } else {
        await button.click()
      }
      const status = staff.getByRole('status')
      await expect(status).toContainText(/Disetujui. Premium aktif sampai .*UTC/)
      expect(posts).toEqual([detail+'/approve'])
      expect(dialogs).toEqual([])
      expect(new URL(staff.url()).pathname).toBe(surface==='queue'?'/admin/payments':detail)
      const saved=fixture('inspect',data.reference)
      expect(saved).toMatchObject({state:'approved',mode:'manual_staff_attestation',grants:1,settlements:0,events:1})
      await expect(status).toContainText(saved.end)
      if (process.env.NH_QA_RECORDS) {
        fs.appendFileSync(process.env.NH_QA_RECORDS, JSON.stringify({
          role, surface, width, javascript, reference:data.reference, requests:posts, dialogs, ...saved,
        }) + '\n')
      }
      await expect(staff.locator('dialog[open]')).toHaveCount(0)
      await screen('approved')
      await buyer.reload()
      await expect(buyer.getByTestId('tier')).toHaveText('Premium')
      await screen('customer-premium', buyer)
      await buyer.goto('/studio/')
      expect(new URL(buyer.url()).pathname).toBe('/studio/')
    } finally {
      await customer.close()
      await context.close()
    }
  })
}

test('two rapid submissions of the same claimed order produce exactly one approval', async ({page}) => {
  const data = fixture('admin')
  await signIn(page, data.staff, data.password)
  await page.locator('#code').fill(data.code)
  await page.getByRole('button', {name:'Lanjut'}).click()
  const detail = '/admin/payments/' + data.reference
  await page.goto(detail)
  const form = page.locator('form').filter({has:page.getByRole('button', {name:'Setujui permintaan ' + data.reference})})
  const token = await form.locator('[name="_token"]').inputValue()
  const send = () => page.request.post(detail + '/approve', {form:{_token:token}, maxRedirects:0})
  const responses = await Promise.all([send(), send()])
  expect(responses.map(r=>r.status())).toEqual([302,302])
  expect(responses.map(r=>new URL(r.headers().location).pathname)).toEqual([detail,detail])
  expect(fixture('inspect',data.reference)).toMatchObject({state:'approved',grants:1,events:1,settlements:0})
})

test('a received SMTP reset link changes the password and permits the next login', async ({page}) => {
  const email = 'reset.browser@e2e.test'
  const before = 'original-local-password'
  const after = 'changed-local-password'
  await page.goto('/register')
  await page.locator('#name').fill('QA Reset')
  await page.locator('#email').fill(email)
  await page.locator('#password').fill(before)
  await page.locator('#password_confirmation').fill(before)
  await page.getByRole('button', {name:'Daftar'}).click()
  await expect(page).toHaveURL(/\/account$/)
  await page.getByRole('button', {name:'Keluar'}).click()
  const position = fs.statSync(MAILBOX).size
  await page.goto('/forgot-password')
  await page.locator('#email').fill(email)
  await page.getByRole('button', {name:'Kirim tautan reset'}).click()
  const received = () => fs.readFileSync(MAILBOX).subarray(position).toString('utf8')
    .replace(/=\r?\n/g,'').replace(/=3D/g,'=').replace(/&amp;/g,'&')
  await expect.poll(received).toContain('To: ' + email)
  const match = received().match(/http:\/\/127\.0\.0\.1:\d+\/reset-password\/[0-9a-f]+\?email=reset(?:%2E|\.)browser(?:%40|@)e2e\.test/i)
  expect(Boolean(match)).toBe(true)
  await page.goto(match[0])
  await page.locator('#password').fill(after)
  await page.locator('#password_confirmation').fill(after)
  await page.getByRole('button',{name:'Simpan'}).click()
  await expect(page).toHaveURL(/\/login$/)
  await signIn(page,email,after)
  await expect(page).toHaveURL(/\/account$/)
})
