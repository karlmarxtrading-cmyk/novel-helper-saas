import { test, expect } from '@playwright/test'
import type { AddressInfo } from 'node:net'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { mod, start, openFromDisk, useDiskPickers, readDisk, waitSafe, openManuscript } from './helpers'
const source = '## Chapter 1 — Dua\n\nAsli 😀.\n\n## Chapter 2 — Dua\n\nPenutup.\n'

test('live language change keeps the same editor, selection, undo, file and notes', async ({page}) => {
  await useDiskPickers(page)
  await start(page)
  await openFromDisk(page,'uji.md',source)
  await page.keyboard.press(mod+'+3')
  const editor = page.locator('.cm-content')
  await editor.click()
  await page.keyboard.press(mod+'+End')
  await page.keyboard.insertText(' tambahan 😀')
  await page.keyboard.press('Shift+ArrowLeft')
  const measure = () => editor.evaluate(el=>{
    const selection = window.getSelection()!
    const range = selection.getRangeAt(0)
    const prefix = document.createRange()
    prefix.setStart(el,0)
    prefix.setEnd(range.startContainer, range.startOffset)
    return {from:prefix.toString().length,selected:range.toString(),text:el.textContent,scroll:el.parentElement!.scrollTop}
  })
  await editor.evaluate(el=>Object.assign(window,{initialEditor:el}) && true)
  const before = await measure()
  await page.getByRole('button',{name:'Typography',exact:true}).click()
  await page.getByLabel('Language',{exact:true}).selectOption('id')
  await expect(page.locator('html')).toHaveAttribute('lang','id')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveAttribute('aria-label','Sumber Markdown untuk bab ini')
  await editor.focus()
  expect(await editor.evaluate(el=>el===(window as Window & {initialEditor?:Element}).initialEditor)).toBe(true)
  expect(await measure()).toEqual(before)
  await expect(page.locator('.reader-preview')).toBeVisible()
  await expect(page.getByRole('button',{name:'Elemen Novel',exact:true})).toHaveCount(1)
  await page.getByRole('button',{name:'Elemen Novel',exact:true}).click()
  await expect(page.locator('#notes-category option')).toHaveCount(15)
  await editor.focus()
  await page.keyboard.press(mod+'+z')
  await expect(editor).not.toContainText('tambahan')
  await page.keyboard.press(mod+'+Shift+z')
  await expect(editor).toContainText('tambahan')
  await page.keyboard.press(mod+'+s')
  await expect.poll(()=>readDisk(page,'uji.md')).toContain('tambahan 😀')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('lang','id')
})

test('offline first-use of Elements, all 15 categories and optional guide, no extra navigator', async ({page,context})=>{
  await start(page)
  await expect(page.locator('html')).toHaveAttribute('data-offline-ready','true')
  await openManuscript(page,'offline.md',source)
  await waitSafe(page)
  expect(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/NotesPanel-')))).toBe(false)
  await context.setOffline(true)
  await page.getByRole('button',{name:'Novel Elements',exact:true}).click()
  const select = page.locator('#notes-category')
  await expect(select.locator('option')).toHaveCount(15)
  const ids=await select.locator('option').evaluateAll(opts=>opts.map(o=>(o as HTMLOptionElement).value))
  expect(new Set(ids).size).toBe(15)
  for (const category of ids) {
    await select.selectOption(category)
    await page.getByRole('button',{name:'New',exact:true}).click()
    await page.getByRole('textbox',{name:'Title',exact:true}).fill(category)
    await page.getByRole('textbox',{name:'Note',exact:true}).fill('Keterangan 😀')
    await page.getByText('Description guide',{exact:true}).click()
    await expect(page.locator('.note-guide > p')).not.toBeEmpty()
  }
  await waitSafe(page)
  await page.reload()
  await page.getByRole('button',{name:'Novel Elements',exact:true}).click()
  await expect(page.locator('#notes-category option')).toHaveCount(15)
  await select.selectOption('glossary')
  await expect(page.locator('.note-title')).toHaveText('glossary')
})

test('without Web Locks a stale tab cannot replace a newer IndexedDB revision',async({context,page})=>{
  await context.addInitScript(()=>Object.defineProperty(Navigator.prototype,'locks',{configurable:true,get:()=>undefined}))
  await start(page)
  await openManuscript(page,'twin.md',source)
  await page.keyboard.press(mod+'+2')
  await waitSafe(page)
  const other=await context.newPage()
  await other.goto('./')
  await expect(other.locator('.workspace')).toBeVisible()
  await other.keyboard.press(mod+'+2')
  await expect(other.locator('.cm-content')).toBeVisible()
  const write = async (p:typeof page,text:string) => {
    await p.locator('.cm-content').focus()
    await p.keyboard.press(mod+'+End')
    await p.keyboard.insertText(text)
  }
  await write(page,'SAVED_BY_FIRST')
  await waitSafe(page)
  await write(other,'STALE_DRAFT')
  await expect(other.locator('.save-state.is-local')).toHaveClass(/is-failed/)
  await expect(other.locator('.cm-content')).toContainText('STALE_DRAFT')
  const text=await page.evaluate(async()=>{const db=await new Promise<IDBDatabase>((ok,no)=>{const r=indexedDB.open('novel-helper');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})
    const result=await new Promise<{raw:string}[]>((ok,no)=>{const r=db.transaction('segments').objectStore('segments').getAll();r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})
    db.close();return result.map(x=>x.raw).join('')})
  expect(text).toContain('SAVED_BY_FIRST')
  expect(text).not.toContain('STALE_DRAFT')
})

test('inspection flag preserves editing, IME, native context menu and normal shortcuts',async({page})=>{
  await start(page)
  await openManuscript(page,'flag.md',source)
  await page.keyboard.press(mod+'+2')
  const key = (target:string,key:string,extra:Record<string,boolean>={}) => page.locator(target).first().evaluate((el,opts)=>el.dispatchEvent(new KeyboardEvent('keydown',{key:opts.key,...opts.extra,bubbles:true,cancelable:true})),{key,extra})
  // SaaS build: the guard is ON by default. Switching it off restores the browser shortcut; switching it on again re-arms it.
  // Writing shortcuts (clipboard, undo/redo, select all) behave exactly the same with the guard on or off.
  const combos = ['c','v','x','z','y','a']
  const sample = async () => [...await Promise.all(combos.map(c=>key('.doc-name',c,{ctrlKey:true}))), ...await Promise.all(combos.map(c=>key('.cm-content',c,{ctrlKey:true})))]
  await page.evaluate(()=>getSelection()?.removeAllRanges())
  expect(await key('.doc-name','F12')).toBe(false)
  const withGuard = await sample()
  await page.getByRole('button',{name:'Typography',exact:true}).click()
  await page.getByText('Deter inspection shortcuts',{exact:true}).click()
  await page.keyboard.press('Escape')
  await page.evaluate(()=>getSelection()?.removeAllRanges())
  expect(await key('.doc-name','F12')).toBe(true)
  expect(await sample()).toEqual(withGuard)
  await page.getByRole('button',{name:'Typography',exact:true}).click()
  await page.getByText('Deter inspection shortcuts',{exact:true}).click()
  await page.keyboard.press('Escape')
  await page.evaluate(()=>getSelection()?.removeAllRanges())
  expect(await key('.doc-name','F12')).toBe(false)
  expect(await key('.cm-content','F12')).toBe(true)
  expect(await key('.doc-name','F12',{isComposing:true})).toBe(true)
  expect(await key('.doc-name','p',{ctrlKey:true})).toBe(true)
  expect(await page.locator('.cm-content').evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true})))).toBe(true)
  await expect(page.locator('.cm-content')).toContainText('Asli 😀.')
})

test('service worker waits with two tabs, preserves typing, then honors a requested reload',async({context,page})=>{
  let generation=1
  const server=createServer(async(req,res)=>{
    try {
      const pathname=new URL(req.url!,'http://localhost').pathname
      const file=join(process.cwd(),'dist',pathname==='/'?'index.html':pathname)
      const mime: Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'}
      const body=await readFile(file)
      res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream','Cache-Control':'no-cache'})
      res.end(pathname==='/sw.js'?body.toString().replace(/(3\.1\.0-[0-9a-f]{12})/, '$1-test'+generation):body)
    }catch {res.writeHead(404);res.end()}
  })
  await new Promise<void>(ok=>server.listen(0,'127.0.0.1',ok))
  const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port
  try {
    await page.goto(origin)
    await expect(page.locator('html')).toHaveAttribute('data-offline-ready','true')
    await page.getByRole('button',{name:'Start New Manuscript'}).click()
    await page.locator('.cm-content').focus()
    await page.keyboard.insertText('Saat menunggu')
    await waitSafe(page)
    const other=await context.newPage()
    await other.goto(origin)
    generation=2
    await page.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update()})
    await expect(page.getByRole('button',{name:'Save and reload'})).toBeVisible()
    await page.getByRole('button',{name:'Save and reload'}).click()
    await expect(page.getByText('Close other Novel Helper tabs to update.')).toBeVisible()
    await other.close()
    await page.locator('.cm-content').focus()
    await page.keyboard.press(mod+'+End')
    await page.keyboard.insertText(' — tambahan')
    await Promise.all([page.waitForNavigation(),page.getByRole('button',{name:'Save and reload'}).click()])
    await expect(page.locator('.cm-content')).toContainText('Saat menunggu — tambahan')
    await expect(page.getByRole('button',{name:'Save and reload'})).toHaveCount(0)
  }finally {server.closeAllConnections();await new Promise<void>(ok=>server.close(()=>ok()))}
})

test('a failed optional Notes import leaves the editor usable and retry opens the panel',async({browser})=>{
  const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:900}})
  const page=await context.newPage()
  try {
    await page.goto('http://localhost:4179/')
    await page.getByRole('button',{name:'Start New Manuscript'}).click()
    await page.locator('.cm-content').focus()
    await page.keyboard.insertText('Teks awal')
    let fail=true
    await page.route('**/assets/NotesPanel-*.js*',route=>fail?route.abort():route.continue())
    await page.getByRole('button',{name:'Novel Elements',exact:true}).click()
    await expect(page.getByRole('button',{name:'Panel unavailable. Retry'})).toBeVisible()
    await page.locator('.cm-content').focus()
    await page.keyboard.press(mod+'+End')
    await page.keyboard.insertText(' tetap tersimpan')
    await waitSafe(page)
    fail=false
    await page.getByRole('button',{name:'Panel unavailable. Retry'}).click()
    await expect(page.locator('#notes-category')).toBeVisible()
    await expect(page.locator('.cm-content')).toContainText('Teks awal tetap tersimpan')
  } finally {await context.close()}
})

for(const width of [320,360,390,768,900,901,1180,1181,1440,720]) {
  test('Elements and keyboard navigation at '+width+' CSS pixels',async({page})=>{
    await page.setViewportSize({width,height:width===720?450:820})
    await start(page)
    await openManuscript(page,'responsive.md',source)
    const trigger=page.locator('#novel-elements-access')
    if(width<=900) await page.locator('.topbar button').first().click()
    await expect(trigger).toBeVisible()
    await trigger.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('#tab-notes')).toBeFocused()
    await expect(page.locator('#notes-category')).toBeVisible()
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.locator('.inspector-head > button').click()
    await expect(trigger).toBeFocused()
    expect(await trigger.ariaSnapshot()).toContain('Novel Elements')
  })
}

test('a note follows its specific chapter through rename and shows a missing reference after deletion',async({page})=>{
  await start(page)
  await openManuscript(page,'duplicate.md','## Chapter 1 — Kota\n\nA.\n\n## Chapter 1 — Kota\n\nB.')
  await page.getByRole('button',{name:'Novel Elements',exact:true}).click()
  await page.locator('#notes-category').selectOption('chapter')
  await page.locator('.notes-head button').click()
  await page.locator('.note-input').fill('Second only')
  await page.locator('.note-guide summary').click()
  const link=page.getByLabel('Linked chapter')
  await link.selectOption({index:2})
  const id=await link.inputValue()
  const rows=page.locator('.nav-row:not(.is-static)')
  await rows.nth(1).locator('.nav-open').focus()
  await page.keyboard.press('F2')
  await page.locator('.nav-rename').fill('Baru')
  await page.keyboard.press('Enter')
  await expect(link).toHaveValue(id)
  await expect(link.locator('option:checked')).toContainText('Baru')
  await rows.nth(1).click({button:'right'})
  await page.getByRole('menuitem',{name:/Delete chapter/}).click()
  await page.getByRole('dialog').getByRole('button',{name:'Delete chapter'}).click()
  await expect(link).toHaveValue('__missing')
  await expect(link.locator('option:checked')).toContainText('Not found')
  await expect(page.locator('.note-input')).toHaveValue('Second only')
  await waitSafe(page)
})

test('PWA launch consumer handles an actual file handle and a revoked read without replacing the draft',async({page})=>{
  await page.addInitScript(()=>{
    Object.defineProperty(window,'launchQueue',{configurable:true,value:{
      setConsumer(fn: (params:{files:FileSystemFileHandle[]})=>void){Object.assign(window,{deliverLaunch:fn})}
    }})
  })
  await start(page)
  await page.evaluate(async text=>{
    const handle=await (await navigator.storage.getDirectory()).getFileHandle('launch.md',{create:true})
    const stream=await handle.createWritable();await stream.write(text);await stream.close()
    ;(window as unknown as {deliverLaunch:(params:{files:FileSystemFileHandle[]})=>void}).deliverLaunch({files:[handle]})
  },source)
  await expect(page.locator('.doc-name')).toHaveText('launch.md')
  await expect(page.locator('.prose')).toContainText('Asli')
  await page.evaluate(()=>{
    const gone={kind:'file',getFile:()=>Promise.reject(new DOMException('Gone','NotFoundError'))}
    ;(window as unknown as {deliverLaunch:(params:{files:unknown[]})=>void}).deliverLaunch({files:[gone]})
  })
  await expect(page.locator('.toast').last()).toContainText(/file/i)
  await expect(page.locator('.doc-name')).toHaveText('launch.md')
  await expect(page.locator('.prose')).toContainText('Asli')
})
