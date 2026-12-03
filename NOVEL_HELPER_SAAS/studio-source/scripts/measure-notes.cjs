// Open a generated project with 4,000 notes in a fresh profile on each origin.
const {chromium,expect}=require('@playwright/test')
const fs=require('node:fs/promises')
const [old,current,out]=process.argv.slice(2)
;(async()=>{
 const b=await chromium.launch(process.env.NOVEL_HELPER_CHROMIUM?{executablePath:process.env.NOVEL_HELPER_CHROMIUM}:{})
 const result=[]
 try {for(const [version,url] of [['3.0.1',old],['3.1.0',current]]){
  const c=await b.newContext({viewport:{width:1440,height:900},locale:'en-US',serviceWorkers:'block'})
  const p=await c.newPage()
  await p.goto(url);await p.locator('.landing').waitFor()
  await p.evaluate(()=>{const d=new DataTransfer();d.items.add(new File(['## Chapter 1 — Kota\n\nTeks.'],'many.md'));window.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}))})
  await p.locator('.workspace').waitFor()
  await p.keyboard.press('Control+k')
  await p.getByRole('combobox').fill('Close Manuscript')
  await p.keyboard.press('Enter');await p.locator('.project-open').waitFor()
  await p.evaluate(async()=>{
    const db=await new Promise((r,j)=>{let q=indexedDB.open('novel-helper');q.onsuccess=()=>r(q.result);q.onerror=()=>j(q.error)})
    const t=db.transaction(['notes','projects'],'readwrite');const q=t.objectStore('projects').getAllKeys()
    q.onsuccess=()=>{for(let i=0;i<4000;i++)t.objectStore('notes').put({id:'qa-'+i,projectId:q.result[0],category:'characters',title:'Actor '+i,body:'Keterangan. '.repeat(60),chapter:null,done:false,createdAt:i+1,updatedAt:i+1})}
    await new Promise((r,j)=>{t.oncomplete=r;t.onabort=()=>j(t.error)});db.close()
    const proto=IDBIndex.prototype;const original=proto.getAll;window.noteReads=[]
    proto.getAll=function(...args){if(this.objectStore.name==='notes')window.noteReads.push(performance.now());return original.apply(this,args)}
  })
  const t=await p.evaluate(()=>performance.now())
  await p.locator('.project-open').click();await expect(p.locator('.prose')).toContainText('Teks.')
  const openedMs=await p.evaluate(t=>performance.now()-t,t)
  const noteReadsBefore=await p.evaluate(()=>window.noteReads.length)
  const clickTime=await p.evaluate(()=>performance.now())
  await p.getByRole('tab',{name:'Notes',exact:true}).click()
  await p.locator('.note-title').first().waitFor()
  const notesMs=await p.evaluate(t=>performance.now()-t,clickTime)
  const displayed=await p.locator('.note-title').count()
  const noteReadsAfter=await p.evaluate(()=>window.noteReads.length)
  result.push({version,total:4000,category:'characters',bodyCharacters:720,openedMs,notesMs,displayed,noteReadsBefore,noteReadsAfter})
  if(version==='3.1.0'){expect(noteReadsBefore).toBe(0);expect(displayed).toBe(60);expect(noteReadsAfter).toBe(1)}
  await c.close()
 }}finally{await b.close();await fs.writeFile(out,JSON.stringify(result,null,2))}
})().catch(e=>{console.error(e);process.exitCode=1})
