// Pass paths to the original dist, candidate dist, output directory and an installed Chromium.
const fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http')
const {chromium}=require('playwright')
const [original,candidate,out]=process.argv.slice(2)
const manuscript='## Chapter 1 — Kota\n\nKota yang sama. A line that remains the same.\n\nJalan ini masih ada.'
async function capture(dir,label,browser,results){
  const server=http.createServer(async(req,res)=>{
    try{const pathname=new URL(req.url,'http://localhost').pathname
      const f=path.join(dir,pathname==='/'?'index.html':pathname)
      const m={'.css':'text/css','.js':'text/javascript','.html':'text/html','.svg':'image/svg+xml','.json':'application/json','.png':'image/png'}
      res.writeHead(200,{'Content-Type':m[path.extname(f)]||'application/octet-stream'});res.end(await fs.readFile(f))
    }catch{res.end()}
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  try{for(const [width,height,scale,theme] of [[1440,900,1,'light'],[1440,900,1,'dark'],[390,844,1,'light'],[720,450,2,'light']]){
    const name=label+'-'+width+'-'+theme
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:scale,locale:'en-US',colorScheme:theme,serviceWorkers:'block'})
    const p=await context.newPage()
    await p.goto('http://127.0.0.1:'+server.address().port)
    await p.locator('.landing').waitFor()
    await p.evaluate(text=>{const dt=new DataTransfer();dt.items.add(new File([text],'fixture.md'));window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}))},manuscript)
    await p.locator('.prose p').first().waitFor()
    await p.locator('.save-state.is-safe').first().waitFor()
    await p.mouse.move(0,0)
    await p.screenshot({path:path.join(out,name+'.png'),animations:'disabled'})
    const nodes={}
    for(const selector of ['.topbar','.reader-scroll','.prose','.opener-title','.statusbar']){
      const loc=p.locator(selector).first()
      if(await loc.count())nodes[selector]=await loc.boundingBox()
    }
    await p.locator('.reader-scroll').screenshot({path:path.join(out,name+'-reader.png'),animations:'disabled'})
    results.push({label,width,height,deviceScaleFactor:scale,theme,nodes,overflow:await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),readerText:await p.locator('.prose').innerText()})
    await context.close()
  }}finally{server.closeAllConnections();await new Promise(ok=>server.close(ok))}
}
;(async()=>{await fs.mkdir(out,{recursive:true});const browser=await chromium.launch({executablePath:process.env.NOVEL_HELPER_CHROMIUM||undefined})
  const results=[];try{await capture(original,'3.0.1',browser,results);await capture(candidate,'3.1.0',browser,results)}finally{await browser.close()}
  await fs.writeFile(path.join(out,'layout.json'),JSON.stringify(results,null,2))
})().catch(err=>{console.error(err);process.exitCode=1})
