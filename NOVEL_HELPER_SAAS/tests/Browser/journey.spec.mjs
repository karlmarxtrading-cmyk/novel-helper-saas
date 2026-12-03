// Portal + gated studio, end to end in a real browser against the real Laravel app.
// One serial journey: Owner activation → customer Free → manual transfer → approval →
// Premium studio (editor + Notes) → privacy trace → SW scope → offline → logout/login →
// suspend → unsuspend (stays Free) → second account in the same browser.
import { test, expect } from '@playwright/test'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { BASE, DB, LOG, STATE } from './env.mjs'

test.describe.configure({ mode: 'serial' })

const SENTINEL = 'SENTINEL-NASKAH-' + crypto.randomBytes(6).toString('hex')
const NOTE_SENTINEL = 'SENTINEL-CATATAN-' + crypto.randomBytes(6).toString('hex')
const OWNER = { email: 'owner@e2e.test', password: 'owner-e2e-pass-2026' }
const A = { name: 'Penulis A', email: 'penulis.a@e2e.test', password: 'penulis-a-pass-2026' }
const B = { name: 'Penulis B', email: 'penulis.b@e2e.test', password: 'penulis-b-pass-2026' }

let ownerCtx, owner, userCtx, user, mfaSecret, orderUrl
let lastStep = 0

// RFC 6238 (SHA-1, 6 digits, 30 s). The server refuses a time step it has already accepted,
// so each code uses a step newer than the previous one (waiting when needed).
function base32(s) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of s.replace(/=+$/, '').toUpperCase()) bits += alpha.indexOf(c).toString(2).padStart(5, '0')
  const bytes = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}
function hotp(secret, counter) {
  const buf = Buffer.alloc(8)
  buf.writeBigUInt64BE(BigInt(counter))
  const h = crypto.createHmac('sha1', base32(secret)).update(buf).digest()
  const o = h[h.length - 1] & 0xf
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}
async function totp(secret) {
  for (;;) {
    const now = Math.floor(Date.now() / 1000 / 30)
    const step = Math.max(now, lastStep + 1)
    if (step <= now + 1 && (step === now || (now + 1) * 30 * 1000 - Date.now() > 4000)) {
      lastStep = step
      return hotp(secret, step)
    }
    await new Promise((r) => setTimeout(r, 1000))
  }
}

async function login(page, who) {
  await page.goto('/login')
  await page.fill('#email', who.email)
  await page.fill('#password', who.password)
  await page.getByRole('button', { name: 'Masuk' }).click()
}
async function logout(page) {
  await page.goto('/account')
  await page.getByRole('button', { name: 'Keluar' }).click()
  await expect(page).toHaveURL(/\/login$/)
}
async function reauthIfAsked(page) {
  if (/\/admin\/reauth/.test(page.url())) {
    await page.fill('#password', OWNER.password)
    await page.fill('#code', await totp(mfaSecret))
    await page.getByRole('button', { name: 'Konfirmasi' }).click()
  }
}
async function verificationLinkFor(email, sinceBytes) {
  for (let i = 0; i < 40; i++) {
    const raw = fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').slice(sinceBytes) : ''
    const text = raw.replace(/=\r?\n/g, '').replace(/=3D/g, '=').replace(/&amp;/g, '&')
    if (text.includes(email)) {
      const m = text.match(/http:\/\/127\.0\.0\.1:\d+\/email\/verify\/\d+\/[0-9a-f]+\?expires=\d+&signature=[0-9a-f]+/)
      if (m) return m[0]
    }
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error('verification mail not found in the mail log')
}
const logSize = () => (fs.existsSync(LOG) ? fs.statSync(LOG).size : 0)
async function adminUser(page, email) {
  await page.goto('/admin/users?q=' + encodeURIComponent(email))
  await page.getByRole('link', { name: 'Kelola' }).first().click()
}

test.afterAll(async () => {
  await ownerCtx?.close()
  await userCtx?.close()
})

test('S08/S09/S13 Owner bootstrap: temporary password must be changed, then MFA enrolment before /admin', async ({ browser }) => {
  const { ownerTemp } = JSON.parse(fs.readFileSync(STATE, 'utf8'))
  ownerCtx = await browser.newContext()
  owner = await ownerCtx.newPage()
  await login(owner, { email: OWNER.email, password: ownerTemp })
  await expect(owner).toHaveURL(/\/account\/password$/)
  await owner.goto('/admin')
  await expect(owner).toHaveURL(/\/account\/password$/) // nothing else opens first
  await owner.fill('#current_password', ownerTemp)
  await owner.fill('#password', OWNER.password)
  await owner.fill('#password_confirmation', OWNER.password)
  await owner.getByRole('button', { name: 'Simpan' }).click()
  await owner.goto('/admin')
  await expect(owner).toHaveURL(/\/mfa\/setup$/)
  mfaSecret = (await owner.getByTestId('mfa-secret').innerText()).replace(/\s+/g, '')
  await owner.fill('#code', '000000')
  await owner.getByRole('button', { name: 'Aktifkan' }).click()
  await expect(owner).toHaveURL(/\/mfa\/setup$/)
  await owner.fill('#code', await totp(mfaSecret))
  await owner.getByRole('button', { name: 'Aktifkan' }).click()
  await expect(owner).toHaveURL(/\/admin\/?$/)
  for (const s of ['Ringkasan', 'Users', 'Antrean Pembayaran', 'Riwayat Premium', 'Audit']) await expect(owner.getByRole('link', { name: s }).first()).toBeVisible()
})

test('S03/S04/S05/S19/S24/S25 customer registers (Free, /account open while unverified), verifies, orders and claims', async ({ browser }) => {
  userCtx = await browser.newContext()
  user = await userCtx.newPage()
  const since = logSize()
  await user.goto('/register')
  await user.fill('#name', A.name)
  await user.fill('#email', A.email)
  await user.fill('#password', A.password)
  await user.fill('#password_confirmation', A.password)
  await user.getByRole('button', { name: 'Daftar' }).click()
  await expect(user).toHaveURL(/\/account$/)
  await expect(user.getByTestId('tier')).toHaveText('Free')
  // S04: a state-changing POST without the CSRF token is refused (real middleware, not the test client).
  expect((await user.request.post('/logout', { form: {} })).status()).toBe(419)

  // Free + unverified: the studio document redirects to the upgrade page; assets are a hard 403.
  await user.goto('/studio/')
  await expect(user).toHaveURL(/\/account\/upgrade\?from=studio$/)
  expect((await user.request.get('/studio/assets/does-not-matter.js')).status()).toBe(403)
  const shell = await user.request.get('/studio/index.html')
  expect(shell.status()).toBe(403)
  expect(await shell.text()).not.toContain('<div id="root">')

  await user.goto(await verificationLinkFor(A.email, since))
  await user.goto('/account/upgrade')
  await user.getByLabel(/Saya telah membaca Ketentuan/).check()
  await user.getByRole('button', { name: 'Buat order' }).click()
  await expect(user).toHaveURL(/\/orders\/[0-9A-HJKMNP-TV-Z]{26}$/i)
  orderUrl = user.url()
  // Order snapshot shows the synthetic destination before any transfer.
  await expect(user.getByTestId('account-number')).toHaveText('000-TEST-0001')
  await user.getByRole('button', { name: 'Saya sudah bayar' }).click()
  await expect(user.locator('main')).toContainText(/menunggu verifikasi|pending/i)
  // "I have paid" grants nothing.
  await user.goto('/account')
  await expect(user.getByTestId('tier')).toHaveText('Free')
})

test('S13/S27 Owner approves with a real settlement after re-authentication (password + TOTP)', async () => {
  await owner.goto('/admin/payments')
  await owner.locator('table a').first().click()
  await owner.fill('#bank_reference', 'E2E-MUTASI-0001')
  await owner.fill('#amount', '1000')
  await owner.fill('#currency', 'IDR')
  const d = new Date(Date.now() - 60_000)
  await owner.fill('#received_at', d.toISOString().slice(0, 16))
  await owner.getByLabel(/Saya telah memeriksa mutasi rekening/).check()
  await owner.getByRole('button', { name: 'Setujui' }).click()
  // Sensitive action → re-auth first, then back to the form; nothing was approved yet.
  if (/\/admin\/reauth/.test(owner.url())) {
    await reauthIfAsked(owner)
    await owner.fill('#bank_reference', 'E2E-MUTASI-0001')
    await owner.fill('#amount', '1000')
    await owner.fill('#currency', 'IDR')
    await owner.fill('#received_at', d.toISOString().slice(0, 16))
    await owner.getByLabel(/Saya telah memeriksa mutasi rekening/).check()
    await owner.getByRole('button', { name: 'Setujui' }).click()
  }
  await expect(owner.locator('main')).toContainText(/disetujui|approved/i)
  await user.goto('/account')
  await expect(user.getByTestId('tier')).toHaveText('Premium')
})

test('S21/S32/S36 Premium opens the real editor; manuscript and Notes never reach the server; SW scoped to /studio/', async () => {
  const seen = []
  user.on('request', (r) => seen.push({ url: r.url(), method: r.method(), body: r.postData() || '' }))
  await user.goto('/account')
  await user.getByTestId('open-studio').click()
  await expect(user).toHaveURL(/\/studio\/$/)
  await expect(user.getByRole('heading', { name: 'Novel Helper' })).toBeVisible()
  const scope = await user.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  expect(scope).toBe(BASE + '/studio/')

  await user.getByRole('button', { name: 'Start New Manuscript' }).click()
  await expect(user.locator('.cm-content')).toBeFocused()
  await user.keyboard.insertText(`## Chapter 1 — AWAL\n\nKalimat rahasia ${SENTINEL}.`)
  await expect(user.locator('.topbar .save-state.is-local, .focus-bar .save-state.is-local')).toHaveText('Safe locally')
  // Read / Edit / Split modes of the real editor.
  await user.keyboard.press('Control+1')
  await expect(user.locator('.prose')).toContainText(SENTINEL)
  await user.keyboard.press('Control+3')
  await expect(user.locator('.cm-content')).toBeVisible()
  await expect(user.locator('.reader-preview .opener-title')).toHaveText('AWAL')
  await user.keyboard.press('Control+2')
  await expect(user.locator('.cm-content')).toContainText(SENTINEL)

  await user.getByRole('tab', { name: 'Notes' }).click()
  await expect(user.locator('#notes-category option')).toHaveCount(15)
  await user.getByRole('button', { name: 'New', exact: true }).click()
  await user.locator('.note-input').fill('Tokoh rahasia')
  await user.locator('.note-text').fill(NOTE_SENTINEL)
  await expect(user.locator('.topbar .save-state.is-local, .focus-bar .save-state.is-local')).toHaveText('Safe locally')

  // Privacy: every request this tab made — no manuscript or note text in URL or body,
  // and nothing but GET/HEAD to the studio.
  for (const r of seen) {
    expect(r.url).not.toContain(SENTINEL)
    expect(r.body).not.toContain(SENTINEL)
    expect(r.body).not.toContain(NOTE_SENTINEL)
    if (r.url.startsWith(BASE + '/studio/')) expect(['GET', 'HEAD']).toContain(r.method)
    expect(r.url.startsWith(BASE) || r.url.startsWith('data:') || r.url.startsWith('blob:')).toBe(true)
  }
  // Nor in the server's own log (mail log included) or database file.
  expect(fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8') : '').not.toContain(SENTINEL)
  expect(fs.readFileSync(DB).includes(SENTINEL)).toBe(false)

  // The studio service worker does not control portal pages.
  await user.goto('/account')
  expect(await user.evaluate(() => navigator.serviceWorker.controller === null)).toBe(true)
  const regs = await user.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope))
  expect(regs).toEqual([BASE + '/studio/'])
})

test('S37 offline copy opens from this device (documented: offline access cannot be revoked absolutely)', async () => {
  await user.goto('/studio/')
  await expect(user.locator('.workspace, .landing')).toBeVisible()
  await userCtx.setOffline(true)
  await user.reload()
  await expect(user.locator('.workspace, .landing')).toBeVisible()
  await expect(user.locator('body')).toContainText(/Untitled Manuscript/)
  await userCtx.setOffline(false)
})

test('S07/S36 logout keeps the local library; login again opens it', async () => {
  await logout(user)
  const r = await user.request.get('/studio/assets/x.js')
  expect(r.status()).toBe(401)
  expect(await user.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0)
  await login(user, A)
  await user.goto('/studio/')
  await expect(user.locator('body')).toContainText(/Untitled Manuscript/)
})

test('S14/S15/S35 suspend revokes Premium and ends the session; unsuspend stays Free; local data untouched', async () => {
  await adminUser(owner, A.email)
  await owner.getByRole('link', { name: 'Suspend akun dan cabut Premium' }).click()
  await owner.fill('#reason', 'uji E2E suspend')
  await owner.getByLabel('Saya memahami akibatnya.').check()
  await owner.getByRole('button', { name: 'Suspend akun dan cabut Premium' }).click()
  await reauthIfAsked(owner)
  if (/\/confirm\/suspend/.test(owner.url())) {
    await owner.fill('#reason', 'uji E2E suspend')
    await owner.getByLabel('Saya memahami akibatnya.').check()
    await owner.getByRole('button', { name: 'Suspend akun dan cabut Premium' }).click()
  }
  await expect(owner.locator('main')).toContainText(/suspended/i)

  // S37 (honest limit): with NO network the copy already on this device still opens —
  // the server cannot reach it. Terms state this; it is not claimed as revocable.
  await userCtx.setOffline(true)
  await user.goto('/studio/').catch(() => undefined)
  await expect(user.locator('body')).toContainText(/Untitled Manuscript/)
  await userCtx.setOffline(false)

  // Customer's existing session is gone: online navigation goes through the gate.
  await user.goto('/studio/')
  await expect(user).toHaveURL(/\/login$/)
  expect((await user.request.get('/studio/index.html')).status()).toBe(401)
  expect(await user.evaluate(async () => (await indexedDB.databases()).length)).toBeGreaterThan(0)
  await login(user, A)
  await expect(user).toHaveURL(/\/login$/) // suspended cannot sign in

  await adminUser(owner, A.email)
  await owner.getByRole('link', { name: 'Unsuspend' }).click()
  await owner.fill('#reason', 'uji E2E unsuspend')
  await owner.getByLabel('Saya memahami akses tetap Free.').check()
  await owner.getByRole('button', { name: 'Unsuspend' }).click()
  await reauthIfAsked(owner)
  if (/\/confirm\/unsuspend/.test(owner.url())) {
    await owner.fill('#reason', 'uji E2E unsuspend')
    await owner.getByLabel('Saya memahami akses tetap Free.').check()
    await owner.getByRole('button', { name: 'Unsuspend' }).click()
  }
  await login(user, A)
  await expect(user).toHaveURL(/\/account$/)
  await expect(user.getByTestId('tier')).toHaveText('Free')
  await user.goto('/studio/')
  await expect(user).toHaveURL(/\/account\/upgrade\?from=studio$/)

  await owner.goto('/admin/audit')
  for (const a of ['user.suspend', 'user.unsuspend', 'payment.approve']) await expect(owner.locator('main')).toContainText(a)
})

test('S23 second account in the same browser profile is refused by the server', async () => {
  await logout(user)
  await user.goto('/register')
  await user.fill('#name', B.name)
  await user.fill('#email', B.email)
  await user.fill('#password', B.password)
  await user.fill('#password_confirmation', B.password)
  await user.getByRole('button', { name: 'Daftar' }).click()
  await expect(user.getByTestId('tier')).toHaveText('Free')
  await user.goto('/studio/')
  await expect(user).toHaveURL(/\/account\/upgrade\?from=studio$/)
  expect((await user.request.get('/studio/sw.js')).status()).toBe(403)
  await user.goto('/support')
  await expect(user.locator('main')).toContainText('akun lain di profil browser yang sama dapat melihat pustaka lokal yang sama')
})
