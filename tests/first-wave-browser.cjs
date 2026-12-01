const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {resolve, join} = require('node:path');
const {pathToFileURL} = require('node:url');
const {once} = require('node:events');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const profile = await mkdtemp(join(tmpdir(),'last-mile-chrome-'));
  const chrome = spawn(process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    ['--headless=new','--autoplay-policy=no-user-gesture-required','--remote-debugging-port=0','--disable-background-networking','--no-default-browser-check','--no-first-run','--disable-sync','--user-data-dir='+profile,'about:blank'], {stdio:'ignore'});
  let ws;
  try {
    let port;
    for(let i=0;i<60&&!port;i++) {
      try { port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0]; }
      catch { await sleep(200); }
    }
    assert(port,'Chrome startup');
    const [{webSocketDebuggerUrl}] = await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
    ws=new WebSocket(webSocketDebuggerUrl);
    await once(ws,'open');
    let id=0;
    const pending=new Map(),errors=[];
    ws.onmessage=e=>{
      const m=JSON.parse(e.data);
      if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);
      if(m.id && pending.has(m.id)) {
        const {ok,no,timer}=pending.get(m.id);
        clearTimeout(timer);pending.delete(m.id);
        m.error ? no(Error(JSON.stringify(m.error))) : ok(m.result);
      }
    };
    function c(method,params={}) {
      return new Promise((ok,no)=>{
        const key=++id;
        pending.set(key,{ok,no,timer:setTimeout(()=>{pending.delete(key);no(Error('CDP timeout: '+method));},5000)});
        ws.send(JSON.stringify({id:key,method,params}));
      });
    }
    async function js(expression) {
      const r=await c('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
      if(r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
      return r.result.value;
    }
    const navigate = async (query='') => {
      await c('Page.navigate',{url:pathToFileURL(resolve('first-wave.html')).href+query});
      for(let i=0;i<50;i++){
        if(await js("Boolean(window.DispatchRush && document.querySelector('#map svg'))")) return;
        await sleep(100);
      }
      throw Error('Game did not mount from file://');
    };
    const dom = id => 'document.getElementById('+JSON.stringify(id)+')';
    const click = id=>js(dom(id)+'.click()');
    const text = id=>js(dom(id)+'.textContent.trim()');
    const hidden = id=>js(dom(id)+'.hidden');
    const shotsDir = process.env.SHOTS || '';
    async function shot(name) {
      if(!shotsDir) return;
      await sleep(700);
      const {data}=await c('Page.captureScreenshot',{format:'png'});
      await writeFile(join(shotsDir,name+'.png'),Buffer.from(data,'base64'));
    }
    const phone = () => c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
    await c('Runtime.enable');await c('Page.enable');
    await phone();
    for (const locale of ['en', 'ko']) {
      await navigate('?seed=42');
      await js(`Object.assign(document.querySelector('#language'),{value:'${locale}'}).dispatchEvent(new Event('change'))`);
      assert.equal(await js('window.__rush.state.staff'), 2);
      assert.match(await text('staff'),/2\/5/);
      assert.match(await text('recruit-terms'),/0\.55/);
      assert.match(await text('recruit-terms'),locale === 'ko' ? /2분/ : /2 min/i);
      const plan = await js('JSON.stringify(window.__rush.state.plan)');
      assert.equal(await js('document.documentElement.scrollWidth<=innerWidth'),true);
      await click('clock-step');
      assert(await js('__rush.state.orders[0].ready > __rush.state.minute'));
      assert.match(await text('live-feedback'),locale==='ko' ? /가게 앞 주문 0건/ : /0 orders at the shop/);
      const oldPromise = await js('window.__rush.state.orders[0].promise');
      await click('eta-up'); await click('staff-up');
      assert(await js(dom('staff-up')+'.disabled'));
      await click('staff-up');
      assert.equal(await js('__rush.state.staff'),3);
      assert.match(await text('staff'),/3\/5/);
      assert.match(await text('live-feedback'), locale === 'ko' ? /합류 중/ : /joining/);
      assert.equal(await js('window.__rush.state.orders[0].promise'), oldPromise);
      await click('clock-step');
      assert(await js(dom('staff-up')+'.disabled'));
      assert.match(await text('recruit-terms'),locale==='ko' ? /1분 남음/ : /1 min left/);
      await click('clock-step');
      assert.equal(await js(dom('staff-up')+'.disabled'),false,'Next rider can be called on arrival');
      await click('clock-step');
      assert.equal(await js('window.__rush.state.orders[1].buffer'),1);
      assert.equal(await js('window.__rush.state.orders[1].promise'),14);
      assert.equal(await js('window.__rush.state.riders[2].openAt'),3);
      assert.match(await text('live-feedback'), /W1-02/);
      assert(await js('window.__rush.state.orders.some(o=>o.dispatchedAt!==null)'));
      assert.match(await text('live-feedback'), locale === 'ko' ? /픽업/ : /picked up/);
      await shot('first-wave-'+locale);
      await js(`(()=>{for(let n=0;n<120&&window.__rush.state.phase==='playing';n++)document.getElementById('clock-step').click()})()`);
      assert.equal(await hidden('results'),false);
      assert.equal(await hidden('upgrade'),true);
      assert.match(await text('result-story'),/W1-01/);
      assert.match(await text('results'),locale==='ko' ? /임금/ : /wages/i);
      await shot('first-wave-result-'+locale);
      await click('retry');
      assert.equal(await js('window.__rush.state.minute'),0);
      assert.equal(await js('window.__rush.state.staff'),2);
      assert.equal(await js('window.__rush.state.buffer'),0);
      assert.equal(await js('JSON.stringify(window.__rush.state.plan)'),plan);
      assert.equal(await hidden('results'),true);
    }
    assert.deepEqual(errors,[]);
    console.log('First-wave mobile EN/KO: controls, joining, pickup, promise, result and same-rush retry passed.');
  } finally {
    ws?.close();
    if (chrome.exitCode===null && chrome.signalCode===null) {
      const exited=once(chrome,'exit').catch(()=>{});
      chrome.kill();await Promise.race([exited,sleep(3000)]);
    }
    await rm(profile,{recursive:true,force:true}).catch(()=>{});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
