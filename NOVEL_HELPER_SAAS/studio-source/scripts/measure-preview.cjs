// Run against any checked-out Novel Helper project with an installed Playwright and a production dist.
// node reference-browser.cjs /path/to/project /path/to/output.json 4189 [repeats]
const {createRequire}=require('node:module');
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'), os=require('node:os');
const {spawn}=require('node:child_process');
const dir=path.resolve(process.argv[2]), out=path.resolve(process.argv[3]), port=Number(process.argv[4]), reps=Number(process.argv[5]||3);
const {chromium}=createRequire(path.join(dir,'package.json'))('playwright');
const origin='http://127.0.0.1:'+port;
const blockWorker = process.env.NOVEL_HELPER_BLOCK_PREVIEW_WORKER === '1';
const title='## Chapter 1 — Reference preview';
const para='Mikail membaca surat sambil mendengarkan orang yang menyebut namanya. '.repeat(6);
const manuscript=title+'\n\nBab dimulai dengan [kota][k]. Catatan pertama[^b].\n\n'+
  Array.from({length:460},(_,i)=>'Bagian '+i+'. '+para+(i===240?' [kota][k] dan catatan kedua[^a].':'')).join('\n\n')+
  '\n\nAkhir dokumen. Catatan pertama muncul lagi[^b].\n\n[k]: https://example.org/kota\n\n[^a]: Catatan kedua.\n\n[^b]: Catatan pertama.';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const output={scope:'Chronological tests on a dedicated Chromium process. Cold application and browser context per sample, service workers blocked to isolate the preview. DOM equality digest includes links, footnotes, code, text and line attributes. Measures only this synthetic fixture.',host:os.platform()+' '+os.arch(),node:process.version,
  blockWorker,fixture:{sha256:crypto.createHash('sha256').update(manuscript).digest('hex'),chars:manuscript.length},samples:[]};
async function main(){
 const server=spawn(process.execPath,['scripts/serve-dist.mjs',String(port)],{cwd:dir,stdio:'ignore'});
 let browser;
 try{
  for(let i=0;i<50;i++){try{if((await fetch(origin)).ok)break;}catch{}await pause(100);}
  browser=await chromium.launch({executablePath:process.env.NOVEL_HELPER_CHROMIUM || undefined});
  output.browser=browser.version();
  for(let i=0;i<reps;i++){
   const context=await browser.newContext({viewport:{width:1440,height:900},locale:'en-US',serviceWorkers:'block'});
   if(blockWorker) await context.route('**/assets/previewWorker-*.js',route=>route.abort('failed'));
   const page=await context.newPage();
   page.setDefaultTimeout(30000);
   const errors=[],workers=[];
   page.on('pageerror',e=>errors.push(String(e)));
   page.on('worker',w=>workers.push(new URL(w.url()).pathname));
   await page.goto(origin);
   await page.getByRole('button',{name:'Open Markdown File',exact:true}).waitFor();
   await page.evaluate(text=>{
    const d=new DataTransfer();d.items.add(new File([text],'reference.md',{type:'text/markdown',lastModified:10}));
    window.__preview={tasks:[],paints:[],start:performance.now()};
    const r=window.__preview;
    if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
      new PerformanceObserver(list=>r.tasks.push(...list.getEntries().filter(e=>e.startTime>=r.start).map(e=>({at:e.startTime-r.start,ms:e.duration})))).observe({type:'longtask'});
    }
    function frame(){
      const old=r.paints.at(-1)||{at:0};const at=performance.now()-r.start;
      r.paints.push({at,gap:at-old.at,p:document.querySelectorAll('article .md-chunk p').length});
      if(r.active!==false)requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    for(const type of ['dragenter','dragover','drop'])window.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:d}));
   },manuscript);
   await page.locator('article .md-chunk section.footnotes').waitFor({state:'attached'});
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const data=await page.evaluate(()=>{
     const r=window.__preview;r.active=false;
     const chunks=[...document.querySelectorAll('article .md-chunk')];
     const markup=chunks.map(el=>el.innerHTML).join('');
     return {elapsed:performance.now()-r.start,tasks:r.tasks,paints:r.paints,markup,
       sourceBlocks:[...document.querySelectorAll('article .md-chunk > [data-l]')].map(x=>x.getAttribute('data-l')),
       externalLinks:[...document.querySelectorAll('article .md-chunk a')].map(x=>x.getAttribute('href')),
       footnotes:[...document.querySelectorAll('article .footnotes li')].map(x=>x.textContent.trim())};
   });
   const first=data.paints.find(x=>x.p>0), last=data.paints.at(-1);
   const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
   output.samples.push({i,elapsedMs:data.elapsed,firstPreviewMs:first?.at,firstGroupParagraphs:first?.p,lastParagraphs:last?.p,
     maxFrameGapMs:Math.max(...data.paints.map(p=>p.gap)),longTasks:data.tasks,mainLongTaskMs:data.tasks.reduce((s,e)=>s+e.ms,0),
     sourceBlockCount:data.sourceBlocks.length,sourceLineSha256:digest(data.sourceBlocks.join(',')),innerHTMLSha256:digest(data.markup),
     externalLinks:data.externalLinks,footnotes:data.footnotes,workers,errors});
   fs.writeFileSync(out,JSON.stringify(output,null,2));
   await context.close();
  }
 }finally{await browser?.close();server.kill();}
}
main().catch(e=>{output.error=String(e);fs.writeFileSync(out,JSON.stringify(output,null,2));console.error(e);process.exitCode=1});
