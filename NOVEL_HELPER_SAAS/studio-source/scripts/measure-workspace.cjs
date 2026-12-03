// Usage: node profil-lokal.cjs PROJECT_DIRECTORY OUTPUT_JSON [REPEATS] [PORT]
// Run on a dedicated local QA machine. A fresh browser context is used for each sample.
// Set NOVEL_HELPER_CHROMIUM to use an installed standalone Chromium executable.
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {createRequire} = require('node:module');
const {createHash} = require('node:crypto');
const {spawn} = require('node:child_process');
const project = path.resolve(process.argv[2]);
const output = path.resolve(process.argv[3]);
const repeats = Number(process.argv[4] || 3);
const port = Number(process.argv[5] || 4188);
const {chromium} = createRequire(path.join(project, 'package.json'))('playwright');
const origin = 'http://127.0.0.1:' + port;
const sizes = [10000,100000,500000];
const hash = x=>createHash('sha256').update(x).digest('hex');
const median = xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)];
const sleep = ms => new Promise(done=>setTimeout(done,ms));
function generate(targetWords) {
  const n = 50;
  const words = 'penulis duduk membaca surat di dekat jendela saat matahari terbit'.split(' ');
  const chapters = [];
  for(let i=1;i<=n;i++) {
    const body = Array.from({length:targetWords/n},(_,j)=>words[(i+j)%words.length]+((j+1)%50===0?'\n\n':' ')).join('');
    chapters.push('## Chapter '+i+' — Bagian '+i+'\n\n'+body+'\n\n'+(i===n?'ujipenutup':'')+'\n');
  }
  return chapters.join('\n');
}
function write(r) {
  fs.writeFileSync(output,JSON.stringify(r,null,2)+'\n');
}
async function waitServer(child) {
  for(let i=0;i<75;i++) {
    if(child.exitCode !== null) throw Error('Static server failed with '+child.exitCode);
    try{if ((await fetch(origin)).ok) return;}catch{}
    await sleep(100);
  }
  throw Error('No local server on '+origin);
}
async function twoFrames(page) {
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function collectNav(page) {
  await twoFrames(page);
  return page.evaluate(()=>{
    const nav = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource')
      .filter(x=>x.name.startsWith(location.origin+'/'))
      .map(x=>({path:new URL(x.name).pathname, initiator:x.initiatorType, bytes:x.transferSize, decoded:x.decodedBodySize, queueToEndMs:x.responseEnd-x.startTime}));
    return {domContentLoadedMs:nav.domContentLoadedEventEnd,landingFramesMs:performance.now(),shellBytes:nav.transferSize,resources,resourceRequestCount:resources.length,
      longTasks:window.__qaTasks.slice(),jsHeapUsed:performance.memory?.usedJSHeapSize || null};
  });
}
async function runSample(browser, fixture, words, index) {
  const context = await browser.newContext({viewport:{width:1440,height:900},locale:'en-US',colorScheme:'light'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror',err=>errors.push(String(err)));
    await page.addInitScript(()=>{
      window.__qaTasks=[];
      if(PerformanceObserver.supportedEntryTypes.includes('longtask')) {
        new PerformanceObserver(list=>window.__qaTasks.push(...list.getEntries().map(e=>({at:e.startTime,ms:e.duration})))).observe({type:'longtask',buffered:true});
      }
    });
    await page.goto(origin);
    await page.locator('.landing').waitFor();
    const cold=await collectNav(page);
    await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true));
    await page.reload();
    await page.locator('.landing').waitFor();
    const warm=await collectNav(page);
    // Measure using the page's performance clock, including end-of-paint sampling.
    const mark = ()=>page.evaluate(()=>performance.now());
    const since = async t=>{await twoFrames(page);return (await mark())-t;};
    const openedAt=await mark();
    await page.evaluate(source=>{
      const dt=new DataTransfer();
      dt.items.add(new File([source],'synthetic.md',{type:'text/markdown',lastModified:1700000000000}));
      for(const eventName of ['dragenter','dragover','drop'])
        window.dispatchEvent(new DragEvent(eventName,{dataTransfer:dt,bubbles:true,cancelable:true}));
    },fixture);
    await page.locator('.doc-name').filter({hasText:'synthetic.md'}).waitFor();
    const openMs=await since(openedAt);
    await page.getByRole('radio',{name:'Edit mode'}).click();
    await page.locator('.cm-content').waitFor();
    await page.getByRole('button',{name:'Search manuscript',exact:true}).click();
    const search = page.locator('#manuscript-search');
    await search.waitFor();
    const searchAt=await mark();
    await search.fill('ujipenutup');
    await page.locator('.hit [data-hit],button.hit').first().waitFor();
    if(await page.locator('button.hit').count()!==1) throw Error('Expected one fixture hit');
    const firstSearchMs=await since(searchAt);
    const textEditor = page.locator('.cm-content');
    await page.locator('.cm-line').nth(2).click({position:{x:20,y:6}});
    await page.keyboard.press('End');
    const typing=[];
    for(const c of 'kata') {
      const before=await mark();
      await page.keyboard.insertText(c);
      const ms=await since(before);
      typing.push(ms);
    }
    const splitAt=await mark();
    await page.getByRole('radio',{name:'Split mode'}).click();
    await page.locator('.reader-scroll article .md-chunk p').first().waitFor();
    const splitMs=await since(splitAt);
    const featureAt=await mark();
    await page.getByRole('tab',{name:/^Notes$/}).click();
    await page.locator('#notes-category').waitFor();
    const notesMs=await since(featureAt);
    if(index===0 && words===10000) {
      await page.getByRole('tab',{name:'Outline'}).click();
      await page.getByRole('radio',{name:'Edit mode'}).click();
      await page.locator('.cm-content').waitFor();
      await page.screenshot({path:output.replace(/\.json$/, '.png')});
    }
    const end=await page.evaluate(()=>({longTasks:window.__qaTasks.slice(),jsHeapUsed:performance.memory?.usedJSHeapSize||null,chapterCount:document.querySelectorAll('.nav-row:not(.is-static)').length}));
    if(end.chapterCount!==50) throw Error('Wrong number of chapters '+end.chapterCount);
    return {index,words,fixtureBytes:Buffer.byteLength(fixture),fixtureSHA256:hash(fixture),cold,warm,openMs,firstSearchMs,editWhileSearchActiveMs:typing,medianEditMs:median(typing),splitMs,notesMs,end,errors};
  } finally {await context.close();}
}
(async()=>{
  let browser;
  const server=spawn(process.execPath,['scripts/serve-dist.mjs',String(port)],{cwd:project,stdio:'ignore'});
  const result={os:os.platform()+' '+os.arch(),node:process.version,app:JSON.parse(fs.readFileSync(path.join(project,'package.json'))).version,
    conditions:'Chromium headless, local static server with production headers, 1440×900, no throttling. Each sample opens a new browser context, then reloads after service-worker readiness. Timing includes automation round trips and two animation frames. Synthetic fixtures of 50 chapters. One exact rare query is held active through four insertions. Not field INP.',samples:[]};
  try {
    await waitServer(server);
    browser=await chromium.launch({executablePath:process.env.NOVEL_HELPER_CHROMIUM||undefined,args:['--enable-precise-memory-info']});
    result.browser=browser.version();
    for(let i=0;i<repeats;i++) for(const words of sizes) {
      const sample=await runSample(browser,generate(words),words,i);
      result.samples.push(sample);
      write(result);
      console.log('profile',i,words,Math.round(sample.firstSearchMs),Math.round(sample.medianEditMs));
    }
    result.medians=sizes.map(words=>{
      const rows=result.samples.filter(x=>x.words===words);
      return {words,n:rows.length,...Object.fromEntries(['openMs','firstSearchMs','medianEditMs','splitMs','notesMs'].map(k=>[k,median(rows.map(r=>r[k]))])),
        coldReadyMs:median(rows.map(r=>r.cold.landingFramesMs)),warmReadyMs:median(rows.map(r=>r.warm.landingFramesMs)),
        longTasks:median(rows.map(r=>r.end.longTasks.length)),endHeapBytes:median(rows.map(r=>r.end.jsHeapUsed))};
    });
    write(result);
  } catch(e){result.error=String(e);write(result);throw e;}
  finally{if(browser)await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
