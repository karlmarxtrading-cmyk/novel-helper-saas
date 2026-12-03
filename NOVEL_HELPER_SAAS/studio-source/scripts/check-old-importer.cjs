// Start a 3.1.0 static server and a 3.0.1 server on different local origins.
const {chromium,expect}=require('@playwright/test')
const fs=require('node:fs/promises')
const {createHash}=require('node:crypto')
const [current,old,out]=process.argv.slice(2)
;(async()=>{
  const b=await chromium.launch(process.env.NOVEL_HELPER_CHROMIUM?{executablePath:process.env.NOVEL_HELPER_CHROMIUM}:{})
  try{
    const p=await b.newPage({locale:'en-US',acceptDownloads:true})
    await p.goto(current)
    await p.getByRole('button',{name:'Start New Manuscript'}).click()
    await p.locator('.cm-content').fill('Regression fixture only.')
    await p.keyboard.press('Control+k')
    const field=p.getByRole('combobox')
    await field.fill('Export Novel Helper Backup')
    const pending=p.waitForEvent('download')
    await field.press('Enter')
    const file=await pending
    const bytes=await fs.readFile(await file.path())
    await p.goto(old)
    await p.locator('.landing').waitFor()
    await p.evaluate(data=>{
      const dt=new DataTransfer()
      dt.items.add(new File([new Uint8Array(data)],'v2.novelproject'))
      window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))
    },[...bytes])
    const dialog=p.getByRole('dialog')
    await expect(dialog).toContainText('This backup was made by a newer Novel Helper')
    await expect(dialog).toContainText('Nothing was imported')
    await expect(p.locator('.project-card')).toHaveCount(0)
    await fs.writeFile(out,JSON.stringify({v2ArchiveBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),originalDialog:await dialog.innerText(),importedProjectCount:0},null,2))
  } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
