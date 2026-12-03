// Production cross-browser and accessibility checks. Start npm run serve -- PORT beforehand.
const fs = require('node:fs/promises')
const path = require('node:path')
const {chromium, firefox, webkit, expect} = require('@playwright/test')
const axe = require('axe-core')
const {createHash} = require('node:crypto')
const [origin, output] = process.argv.slice(2)
const engines = {chromium, firefox, webkit}
const sample = '## Chapter 1 — Kota\n\nPuisi 😀.\n\n## Chapter 2 — Kota\n\nPenutup.'
const hash = value => createHash('sha256').update(value).digest('hex')

async function audit(page, state, record) {
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished))
  })
  await page.evaluate(axe.source)
  const outcome = await page.evaluate(async () => {
    const r = await window.axe.run(document, {runOnly: {type: 'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22a','wcag22aa']}})
    return {passes:r.passes.length, incomplete:r.incomplete.map(({id})=>id), violations:r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))}
  })
  record.audits.push({state,...outcome})
}

async function run(name, locale, viewport, results) {
  const result = {engine:name,locale,viewport,audits:[],errors:[]}
  results.push(result)
  let browser
  try {
    browser = await engines[name].launch(name === 'chromium' && process.env.NOVEL_HELPER_CHROMIUM ? {executablePath:process.env.NOVEL_HELPER_CHROMIUM} : {})
    result.version = browser.version()
    const context = await browser.newContext({locale,viewport,acceptDownloads:true,colorScheme: locale === 'id-ID' ? 'dark' : 'light'})
    const p = await context.newPage()
    p.on('pageerror', err=>result.errors.push(err.message))
    await p.goto(origin)
    const id = locale==='id-ID'
    await expect(p.locator('html')).toHaveAttribute('lang',id ? 'id' : 'en')
    await p.locator('.landing').waitFor()
    await audit(p,'landing',result)
    await p.evaluate(text=>{const dt=new DataTransfer();dt.items.add(new File([text],'sample.md'));window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))},sample)
    await expect(p.locator('.prose')).toContainText('Puisi')
    await audit(p,'read',result)
    await p.keyboard.press('Control+2')
    const editor=p.locator('.cm-content')
    await editor.focus()
    await editor.locator('.cm-line').filter({hasText:'Puisi'}).click()
    await p.keyboard.press('End')
    await p.keyboard.insertText(' akhir')
    await expect(editor).toContainText('akhir')
    await p.keyboard.press('Control+3')
    await expect(p.locator('.reader-preview .prose')).toContainText('akhir')
    await audit(p,'split',result)
    if(viewport.width<=900) await p.locator('.topbar button').first().click()
    const entry=p.locator('#novel-elements-access')
    await entry.focus()
    await p.keyboard.press('Enter')
    await expect(p.locator('#tab-notes')).toBeFocused()
    await expect(p.locator('#notes-category option')).toHaveCount(15)
    await p.locator('#notes-category').selectOption('relationships')
    await p.locator('.notes-head button').click()
    await p.locator('.note-input').fill('A & B')
    await p.locator('.note-text').fill('Saling mengenal.')
    await p.locator('.note-guide summary').click()
    await expect(p.locator('.note-guide p')).toBeVisible()
    await audit(p,'elements',result)
    result.accessibilityTree=await p.locator('.inspector').ariaSnapshot()
    await p.screenshot({path:path.join(output,name+'-'+locale+'-elements.png')})
    await p.locator('.inspector-head > button').click()
    await expect(entry).toBeFocused()
    if(viewport.width<=900) await p.keyboard.press('Escape')
    await p.reload()
    await expect(p.locator('.cm-content')).toContainText('akhir')
    const download = p.waitForEvent('download')
    await p.keyboard.press('Control+k')
    const palette=p.getByRole('combobox')
    await palette.fill(id ? 'Unduh Salinan Markdown' : 'Download a Markdown Copy')
    await palette.press('Enter')
    const file = await download
    const bytes = await fs.readFile(await file.path())
    const expected = Buffer.from(sample.replace('Puisi 😀.', 'Puisi 😀. akhir'))
    if (!bytes.equals(expected)) throw Error('Export differs from exact expected UTF-8 bytes')
    if(bytes.includes(Buffer.from('Saling mengenal.')))throw Error('Notes leaked to Markdown')
    result.exportSHA256=hash(bytes)
    await p.keyboard.press('Control+k')
    const commands=p.getByRole('combobox')
    await commands.fill(id ? 'Ekspor Cadangan Proyek' : 'Export Novel Helper Backup')
    const archiving=p.waitForEvent('download')
    await commands.press('Enter')
    const archive=await fs.readFile(await (await archiving).path())
    const restored=await browser.newContext({locale,viewport})
    const copy=await restored.newPage()
    await copy.goto(origin); await copy.locator('.landing').waitFor()
    await copy.evaluate(data=>{const d=new DataTransfer();d.items.add(new File([new Uint8Array(data)],'roundtrip.novelproject'));window.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}))},[...archive])
    await expect(copy.locator('.workspace')).toBeVisible()
    if(viewport.width<=900)await copy.locator('.topbar button').first().click()
    await copy.locator('#novel-elements-access').click()
    await copy.locator('#notes-category').selectOption('relationships')
    await expect(copy.locator('.note-title')).toHaveText('A & B')
    await copy.locator('.note-title').click()
    await expect(copy.locator('.note-text')).toHaveValue('Saling mengenal.')
    result.fullBackupRoundTrip=true
    await restored.close()
    result.overflowElements=await p.evaluate(()=>[...document.body.querySelectorAll('*')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0 && r.right>innerWidth}).slice(0,8).map(e=>({name:e.className?.toString(),right:e.getBoundingClientRect().right})))
    result.layoutOverflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth)
    result.functionalPass=!result.errors.length&&result.layoutOverflow===0
    await context.close()
  } catch(err) { result.functionalPass=false;result.error=String(err) }
  finally {await browser?.close();await fs.writeFile(path.join(output,'results.json'),JSON.stringify(results,null,2))}
}
;(async()=>{
  await fs.mkdir(output,{recursive:true});const results=[]
  for(const name of (process.env.QA_ENGINES || 'chromium,firefox,webkit').split(',')){
    for(const locale of ['en-US','id-ID'])await run(name,locale,locale==='id-ID'?{width:390,height:844}:{width:1440,height:900},results)
  }
  for(const r of results) console.log(r.engine,r.version,r.locale,r.functionalPass,r.error||'',r.audits.map(a=>a.state+':'+a.violations.map(v=>v.id)).join(' '))
  if(results.some(r=>!r.functionalPass||r.audits.some(a=>a.violations.length)))process.exitCode=1
})().catch(err=>{console.error(err);process.exitCode=1})
