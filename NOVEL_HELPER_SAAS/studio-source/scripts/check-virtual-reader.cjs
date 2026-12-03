// Read the rendered app with Guidepup's virtual screen reader. The instrumented
// module is served only by the Playwright route in the isolated test context.
const {chromium, expect} = require('@playwright/test')
const fs = require('node:fs/promises')
const [origin, out] = process.argv.slice(2)
async function read(p, selector) {
  return p.evaluate(async selector=>{
    const {virtual}=await import('/__qa/reader.mjs')
    if (!document.querySelector(selector)) throw Error('Missing reader state '+selector)
    await virtual.start({container: document.body})
    await virtual.clearSpokenPhraseLog()
    try {
      for(let i=0;i<350;i++){
        if(await virtual.lastSpokenPhrase()==='end of document')break
        await virtual.next()
      }
      return await virtual.spokenPhraseLog()
    } finally { await virtual.stop() }
  },selector)
}
;(async()=>{
  const b=await chromium.launch(process.env.NOVEL_HELPER_CHROMIUM?{executablePath:process.env.NOVEL_HELPER_CHROMIUM}:{})
  const results=[]
  try{
    for(const locale of ['en-US','id-ID']){
      const c=await b.newContext({locale,viewport:{width:1440,height:900},serviceWorkers:'block'})
      const p=await c.newPage()
      await p.route('**/__qa/reader.mjs',r=>r.fulfill({path:require.resolve('@guidepup/virtual-screen-reader/browser.js'),contentType:'application/javascript'}))
      await p.goto(origin)
      await p.locator('.landing').waitFor()
      const landing=await read(p,'.landing')
      await p.evaluate(()=>{const d=new DataTransfer();d.items.add(new File(['## Chapter 1 — Kota\n\nLaut.'],'orca.md'));window.dispatchEvent(new DragEvent('drop',{dataTransfer:d,cancelable:true,bubbles:true}))})
      const entry=p.locator('#novel-elements-access')
      await entry.waitFor()
      const navigation=await read(p,'nav')
      await entry.focus();await p.keyboard.press('Enter')
      await expect(p.locator('#tab-notes')).toBeFocused()
      await expect(p.locator('#notes-category option')).toHaveCount(15)
      const notes=await read(p,'.inspector')
      await p.locator('#notes-category').focus()
      await p.keyboard.press('Escape');await expect(entry).toBeFocused()
      const title=locale==='id-ID'?'Elemen Novel':'Novel Elements'
      expect(navigation.filter(s=>s.includes(title))).toHaveLength(1)
      expect(notes.join(' ')).toContain(locale==='id-ID'?'Buku catatan':'Notebook')
      expect(notes.filter(s=>s.startsWith('option,') && s.includes('set size 15'))).toHaveLength(15)
      expect(landing.join(' ')).toContain('Novel Helper')
      results.push({locale,landing,navigation,notes,focusReturned:true})
      await c.close()
    }
  } finally{await b.close();await fs.writeFile(out,JSON.stringify(results,null,2))}
})().catch(e=>{console.error(e);process.exitCode=1})
