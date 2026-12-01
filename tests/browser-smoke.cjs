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
      await c('Page.navigate',{url:pathToFileURL(resolve('index.html')).href+query});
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
    const desktop = () => c('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
    const phone = () => c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:2,mobile:true});
    // Drive one wave through the real buttons: hold staff/buffer targets every minute.
    const playWave = (staff, buffer) => js(`(()=>{const $=id=>document.getElementById(id),S=()=>window.__rush.state;
      for(let n=0;n<120&&S().phase==='playing';n++){
        for(let k=0;k<8&&S().staff<${staff}&&!$('staff-up').disabled;k++)$('staff-up').click();
        for(let k=0;k<8&&S().staff>${staff}&&!$('staff-down').disabled;k++)$('staff-down').click();
        for(let k=0;k<8&&S().buffer<${buffer};k++)$('eta-up').click();
        for(let k=0;k<8&&S().buffer>${buffer};k++)$('eta-down').click();
        $('clock-step').click();
      }})()`);
    await c('Runtime.enable');await c('Page.enable');
    await desktop();
    await navigate('?seed=42');
    assert.equal(await js('document.documentElement.lang'),'en');
    assert.equal(await text('wave-title'),'Lunch');
    assert.equal(await text('staff'),'3/5');
    assert.match(await text('twist'),/Calm/);
    assert.equal(await js("document.querySelectorAll('#wave-dots span').length"),3);
    // Visible copy stays short: count words outside overlays.
    const words = await js("document.querySelector('main').innerText.split(/\\s+/).filter(Boolean).length");
    assert(words <= 30, 'HUD word count '+words);
    await click('staff-up');await click('eta-up');
    assert.equal(await text('staff'),'4/5');assert.equal(await text('buffer'),'+1min');
    await click('play');
    for(let i=0;i<20&&!(await js('window.__rush.state.minute>1'));i++)await sleep(150);
    assert(await js('window.__rush.state.minute>1'),'Real clock advances');
    assert(await js('window.RushAudio.unlocked'),'Audio unlocks on first interaction');
    for(let i=0;i<20&&!(await js('window.RushAudio.musicPlaying'));i++)await sleep(150);
    assert(await js('window.RushAudio.musicPlaying'),'Background music starts after the first click');
    const decoded = await js(`Promise.all(['click','up','down','select','ontime','late','early','miss','surge','upgrade','clear','win','lose','bgm'].map(n=>new Promise(ok=>{const a=new Audio('assets/audio/'+n+'.ogg');a.oncanplaythrough=()=>ok(true);a.onerror=()=>ok(n);a.load();setTimeout(()=>ok(n+'?'),4000);})))`);
    assert.deepEqual(decoded.filter(x=>x!==true),[],'All audio files decode');
    await click('play');
    const paused=await js('window.__rush.state.minute'); await sleep(900);
    assert.equal(await js('window.__rush.state.minute'),paused,'Pause stops the clock');
    const pops = await js(`(()=>{let most=0;for(let n=0;n<10;n++){document.getElementById('clock-step').click();most=Math.max(most,document.querySelectorAll('#fx .pop').length)}return most})()`);
    assert(pops>0,'Delivery popups appear');
    assert.notEqual(await text('on-rate'),'—');
    assert.equal(await js("document.querySelectorAll('#neck .neck-row').length"),3);
    await shot('play-desktop');
    const cash=await text('cash');
    await js("Object.assign(document.querySelector('#language'),{value:'ko'}).dispatchEvent(new Event('change'))");
    assert.equal(await text('cash'),cash,'Language does not reset the run');
    assert.equal(await text('wave-title'),'점심');
    await click('help'); assert.equal(await hidden('rules'),false);
    assert.match(await text('rules-list'),/정시/);
    await click('rules-close'); assert.equal(await hidden('rules'),true);
    await js("Object.assign(document.querySelector('#language'),{value:'en'}).dispatchEvent(new Event('change'))");
    await phone();
    assert(await js('document.documentElement.scrollWidth<=innerWidth'),'No horizontal scroll on phone');
    await shot('play-mobile');
    await desktop();
    // Finish wave 1 (seed 42 winning line: 2 riders +1, Rider pool, 5 +2, skip, 6 +2).
    await navigate('?seed=42');
    await playWave(2,1);
    assert.equal(await hidden('upgrade'),false,'Wave-end overlay');
    assert.match(await text('up-title'),/Wave 1 clear/);
    assert.equal(await js("document.querySelectorAll('#cards button').length"),3);
    assert.match(await text('cards'),/→/,'Cards show predicted effect');
    assert.match(await text('up-next'),/Road closures/);
    assert(await js("document.querySelector('#up-cause .cause-bar')!==null"));
    await shot('waveend-desktop');
    await phone(); await shot('waveend-mobile');
    await js("document.getElementById('cards').scrollIntoView({block:'start'})"); await shot('cards-mobile');
    await desktop();
    await js("document.querySelector('[data-upgrade=fleet]').click()");
    assert.equal(await text('staff'),'3/7');
    assert.match(await text('twist'),/Road closures/);
    await playWave(5,2);
    await click('skip');
    await playWave(6,2);
    assert.equal(await hidden('results'),false);
    assert.equal(await text('result-title'),'Contract met!');
    assert.equal(await js("document.querySelectorAll('#result-cause .wave-cause').length"),3);
    await shot('results-desktop');
    await click('retry');
    await js(`(()=>{for(let w=0;w<3;w++){const b=document.getElementById('clock-step');for(let n=0;n<120&&!b.disabled;n++)b.click();if(!document.getElementById('skip').closest('.overlay').hidden)document.getElementById('skip').click()}})()`);
    assert.equal(await text('result-title'),'Contract missed');
    await click('mute'); assert.equal(await js('window.RushAudio.muted'),true); await click('mute');
    assert.deepEqual(errors,[],'No uncaught browser exceptions');
    console.log('Chrome file:// passed: clock and pause, rider and promise dials, popups, bottleneck meters, both locales, rules overlay, phone layout, wave-end summary with predicted cards, paid upgrade, win and loss, audio unlock, music, 14 audio files decode, mute.');
  } finally {
    ws?.close();
    if (chrome.exitCode===null && chrome.signalCode===null) {
      const exited=once(chrome,'exit').catch(()=>{});
      chrome.kill();await Promise.race([exited,sleep(3000)]);
    }
    await rm(profile,{recursive:true,force:true}).catch(()=>{});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
