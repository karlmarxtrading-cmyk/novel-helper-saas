// Run in an X11 session with Orca, its debug log enabled, and a production server.
const {firefox, expect} = require('@playwright/test')
;(async()=>{
  const b=await firefox.launch({headless:false,firefoxUserPrefs:{'accessibility.force_disabled':-1}})
  try {
    for(const locale of ['en-US','id-ID']){
      const c=await b.newContext({locale,viewport:{width:1440,height:900}})
      const p=await c.newPage()
      await p.goto(process.argv[2])
      await p.bringToFront()
      await p.locator('.landing').waitFor()
      await p.keyboard.press('Tab')
      await p.waitForTimeout(650)
      await p.evaluate(()=>{const d=new DataTransfer();d.items.add(new File(['## Chapter 1 — Kota\n\nLaut.'],'orca.md'));window.dispatchEvent(new DragEvent('drop',{dataTransfer:d,cancelable:true,bubbles:true}))})
      const entry=p.locator('#novel-elements-access')
      await entry.focus()
      await p.waitForTimeout(800)
      await p.keyboard.press('Enter')
      await expect(p.locator('#tab-notes')).toBeFocused()
      await p.waitForTimeout(800)
      await p.locator('#notes-category').focus()
      await p.waitForTimeout(800)
      await p.keyboard.press('Escape')
      await expect(entry).toBeFocused()
      await p.waitForTimeout(650)
      console.log(locale,'Elements → Notes → category → dismiss focus verified')
      await c.close()
    }
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
