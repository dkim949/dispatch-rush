const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {mkdir, mkdtemp, readFile, rm, writeFile} = require('node:fs/promises');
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
      const previousDocument = await js('performance.timeOrigin');
      await c('Page.navigate',{url:pathToFileURL(resolve('index.html')).href+query});
      for(let i=0;i<50;i++){
        if(await js(`performance.timeOrigin !== ${previousDocument} && Boolean(window.__rush && document.querySelector('#map svg'))`)) return;
        await sleep(100);
      }
      throw Error('Game did not mount from file://');
    };
    const dom = id => 'document.getElementById('+JSON.stringify(id)+')';
    const click = id=>js(dom(id)+'.click()');
    const text = id=>js(dom(id)+'.textContent.trim()');
    const hidden = id=>js(dom(id)+'.hidden');
    const state = expr => js('window.__rush.state.'+expr);
    const running = () => js("document.querySelector('#play').classList.contains('running')");
    const pressed = id => js(dom(id)+".getAttribute('aria-pressed')");
    const settingsOpen = () => js("document.querySelector('#shift-settings').open");
    const shotsDir = process.env.SHOTS || '';
    async function shot(name, settle=700) {
      if(!shotsDir) return;
      await sleep(settle);
      await mkdir(shotsDir,{recursive:true});
      const {data}=await c('Page.captureScreenshot',{format:'png'});
      await writeFile(join(shotsDir,name+'.png'),Buffer.from(data,'base64'));
    }
    const desktop = () => c('Emulation.setDeviceMetricsOverride',{width:1440,height:960,deviceScaleFactor:1,mobile:false});
    const phone = (width=390) => c('Emulation.setDeviceMetricsOverride',{width,height:width===320?700:844,deviceScaleFactor:2,mobile:true});
    async function selectLanguage(locale, mobile=false) {
      if (mobile) {
        await js("document.querySelector('#language').focus()");
        for (const key of [locale==='ko'?'End':'Home','Enter']) {
          for (const type of ['keyDown','keyUp']) await c('Input.dispatchKeyEvent',{type,key,windowsVirtualKeyCode:{End:35,Home:36,Enter:13}[key]});
        }
      } else {
        await js(`Object.assign(document.querySelector('#language'),{value:${JSON.stringify(locale)}}).dispatchEvent(new Event('change'))`);
      }
      assert.equal(await js('document.documentElement.lang'),locale);
    }
    async function input(selector, mobile=false) {
      const point = await js(`(()=>{const n=document.querySelector(${JSON.stringify(selector)});n.scrollIntoView({block:'nearest'});
        const r=n.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;
        if(n.disabled || !n.contains(document.elementFromPoint(x,y)))throw Error('Covered button '+(n.id||n.dataset.upgrade));
        return {x,y}})()`);
      if (mobile) {
        await c('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});
        await c('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      } else {
        for (const type of ['mousePressed','mouseReleased']) await c('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
      }
      return point;
    }
    const stepPastChoice = `if (!$('ops-choice').hidden) {choices.push(S().minute); $('ops-keep').click();} $('clock-step').click();`;
    const advanceTo = minute => js(`(()=>{const $=id=>document.getElementById(id),S=()=>window.__rush.state,choices=[];
      for(let n=0;n<120&&S().phase==='playing'&&S().minute<${minute};n++){${stepPastChoice}}
      return choices;})()`);
    // Drive one wave through the real buttons: hold staff/buffer targets every minute.
    const playWave = (staff, buffer) => js(`(()=>{const $=id=>document.getElementById(id),S=()=>window.__rush.state,choices=[];
      for(let n=0;n<120&&S().phase==='playing';n++){
        if(S().staff<${staff}&&!$('staff-up').disabled)$('staff-up').click();
        for(let k=0;k<8&&S().staff>${staff}&&!$('staff-down').disabled;k++)$('staff-down').click();
        for(let k=0;k<8&&S().buffer<${buffer};k++)$('eta-up').click();
        for(let k=0;k<8&&S().buffer>${buffer};k++)$('eta-down').click();
        ${stepPastChoice}
      }
      return choices;})()`);
    await c('Runtime.enable');await c('Page.enable');
    if (process.argv.includes('--paired')) {
      for (const [locale,mobile] of [['en',false],['en',true],['ko',true]]) {
        await (mobile ? phone() : desktop());
        await c('Emulation.setTouchEmulationEnabled',{enabled:mobile});
        await navigate('?seed=42');
        await selectLanguage(locale,mobile);
        const act = selector => input(selector,mobile);
        await act('#start-game');
        await act('#settings-toggle');
        await act('#staff-up');
        await act('#eta-up');
        assert.equal(await state('staff'),3);
        assert.equal(await state('buffer'),1);
        assert.equal(await running(),true);
        await act('#play');
        await navigate('?seed=42');
        const plan = await state('plan');
        const results=[];
        for (const callAt of [20,9]) {
          assert.deepEqual(await state('plan'),plan);
          assert.deepEqual(await js('[__rush.state.staff,__rush.state.cash,__rush.state.buffer]'),[2,30,0]);
          await act('#clock-step');
          await advanceTo(callAt);
          if (!await hidden('ops-choice')) await act('#ops-keep');
          if(callAt===20) await shot('queue-'+locale+(mobile?'-phone':'-desktop'));
          assert.equal(await settingsOpen(),false);
          await act('#settings-toggle');
          await act('#staff-up');
          assert(await js(dom('staff-up')+'.disabled'));
          await click('staff-up');
          assert.equal(await state('staff'),3,'A second tap cannot queue a second rider');
          assert.match(await text('staff-joining'), /Joining|합류 중/);
          if(callAt===9) {
            await act('#clock-step');
            await shot('district-'+locale+(mobile?'-phone':'-desktop'));
          }
          await advanceTo(21);
          const promises=await state('orders.map(o=>o.promise)');
          await act('#eta-up'); await act('#clock-step');
          assert.deepEqual((await state('orders.map(o=>o.promise)')).slice(0,promises.length),promises);
          assert.equal(await state('orders.at(-1).buffer'),1);
          await advanceTo(120);
          await sleep(350);
          if (callAt===20) await shot('shop-'+locale+(mobile?'-phone':'-desktop'));
          await act('[data-upgrade=science]');
          assert.equal(await settingsOpen(),false,'New wave closes Shift settings');
          await act('#settings-toggle');
          await act('#clock-step');
          assert.match(await text('ticket'), /Closure|통제/);
          await advanceTo(120);
          await sleep(350);
          assert.match(await text('up-hint'), /promise error|약속 오차/);
          await act('#skip'); await advanceTo(120);
          assert.equal(await hidden('results'),false);
          const order=await state('orders[5]');
          results.push([order.dispatchedAt,order.outcome,order.payout,await state('waveStats[0].wages'),await state('waveStats.map(w=>w.ontime)')]);
          if(callAt===9) {
            assert.match(await text('result-story'),/Last run|지난 판/);
            assert.match(await text('result-story'),/-1\.77 → -4\.54/);
            await shot('receipt-'+locale+(mobile?'-phone':'-desktop'));
          }
          await act('#retry');
          assert.equal(await settingsOpen(),false,'Replay closes Shift settings');
        }
        assert.deepEqual(results.map(r=>r.slice(0,4)),[[19,'late',3.5,42.35],[16,'ontime',7.5,48.4]]);
        console.log(locale,mobile?'phone':'desktop',JSON.stringify(results));
      }
      await navigate();
      const generated = await js('[__rush.state.seed,__rush.state.plan]');
      for (let wave=0; wave<3; wave++) {
        await advanceTo(120);
        if (wave<2) await click('skip');
      }
      await click('retry');
      assert.deepEqual(await js('[__rush.state.seed,__rush.state.plan]'),generated,'Unpinned city survives replay');
      assert.deepEqual(errors,[]);
      return;
    }
    async function checkLayout(selectors) {
      const failures = await js(`(() => {
        const nodes = [...document.querySelectorAll(${JSON.stringify(selectors)})];
        const boxes = nodes.map(n => [n.id || n.dataset.order,n.getBoundingClientRect()]);
        const failures = document.documentElement.scrollWidth > innerWidth ? ['horizontal scroll'] : [];
        for (const [id,box] of boxes) {
          if (box.width < 44 || box.height < 44) failures.push(id+' is below 44×44');
          if (box.left < 0 || box.right > innerWidth) failures.push(id+' is clipped');
        }
        for (const [i,[id,a]] of boxes.entries()) {
          for (const [other,b] of boxes.slice(i+1)) {
            if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) failures.push(id+' overlaps '+other);
          }
        }
        return failures;
      })()`);
      assert.deepEqual(failures,[],'Clock and primary controls fit');
    }
    async function checkClosedSettings() {
      assert.equal(await settingsOpen(),false);
      assert.equal(await js(`['staff-up','staff-down','eta-up','eta-down','help','mute'].some(id =>
        document.getElementById(id).checkVisibility({contentVisibilityAuto:true}))`),false);
    }
    async function checkTextFit(container, children) {
      const failures = await js(`[...document.querySelectorAll(${JSON.stringify(container)})].flatMap(parent => {
        const outer = parent.getBoundingClientRect();
        return [...parent.querySelectorAll(${JSON.stringify(children)})].filter(node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          const lines = [...range.getClientRects()];
          return !lines.length || lines.some(rect => rect.left < Math.max(0,outer.left)-1 ||
            rect.right > Math.min(innerWidth,outer.right)+1 || rect.top < outer.top-1 || rect.bottom > outer.bottom+1);
        }).map(node => node.textContent);
      })`);
      assert.deepEqual(failures,[],'Decision text is visible and fits within its container');
    }
    async function checkIncoming(locale, count=3) {
      assert.equal(await js("document.querySelector('.ops-incoming').textContent.trim()"),
        locale==='ko'?`앞으로 4분 · 주문 ${count}건`:`Next 4 min · ${count} orders`);
      if (count===3) {
        assert.equal(await js("document.querySelector('.ops-available').textContent.trim()"),
          locale==='ko'?'즉시 배차 1명':'1 rider free');
      }
      await checkTextFit('#ops-choice','.ops-incoming,.ops-available');
    }
    async function checkPayroll(locale) {
      assert.equal(await text('ops-current-pay'),locale==='ko'?'현재 ¤1.10/분':'Now ¤1.10/min');
      assert.equal(await text('ops-cost'),locale==='ko'?'2분 후 합류 · +¤0.55/분':'Joins in 2 min · +¤0.55/min');
      assert.equal(await js("document.getElementById('ops-call').classList.contains('prime') === document.getElementById('ops-keep').classList.contains('prime')"),true,'Both rush choices have equal emphasis');
      await checkTextFit('#ops-choice','#ops-current-pay,#ops-cost');
    }
    const clockButtons = '#play,#speed-normal,#speed-fast,#language';
    const priorityTarget = '.ops-target[data-order="W1-06"]';
    const waitForMinute = async expected => {
      for (let i=0;i<90;i++) {
        if (await state('minute') >= expected) return Date.now();
        await sleep(25);
      }
      assert.fail('Timed out waiting for minute '+expected);
    };
    async function waitForRouteDecision(act=input, locale='en') {
      await advanceTo(15);
      await act('#speed-fast');
      await act('#play');
      await waitForMinute(16);
      assert.equal(await running(),false,'First live route contest pauses');
      assert.equal(await hidden('ops-shop'),true,'Call rider button is hidden during the first live dispatch choice');
      assert.equal(await hidden('ops-route-hint'),false);
      assert.equal(await text('ops-route-hint'),locale==='ko'
        ?'목적지 선택 · ▶ 순서 유지'
        :'Choose a stop · ▶ Keep order');
      await checkTextFit('.ops-board','#ops-route-hint');
      await sleep(700);
      assert.equal(await state('minute'),16);
    }
    async function prioritizeHouse(act, view, live=false) {
      await advanceTo(16);
      assert.deepEqual(await js("[...document.querySelectorAll('.ops-target:not([hidden])')].map(n=>n.dataset.order).sort()"),['W1-05','W1-06']);
      assert.equal(await js("document.querySelector('#map .map-caption').textContent"),
        view.startsWith('ko')?'픽업 대기 ×2':'Ready ×2');
      await checkLayout('.ops-target:not([hidden])');
      const labels = await js(`[...document.querySelectorAll('.ops-target:not([hidden])')].sort((a,b)=>a.dataset.order.localeCompare(b.dataset.order)).map(n =>
        ['.ops-urgency','.ops-trip'].map(selector=>n.querySelector(selector).textContent.trim()))`);
      assert.deepEqual(labels,view.startsWith('ko')
        ? [['5분 남음','예상 5분'],['4분 남음','예상 4분']]
        : [['5 min left','Est. 5 min'],['4 min left','Est. 4 min']]);
      await checkTextFit('.ops-target:not([hidden])','.ops-urgency,.ops-trip');
      await shot('prioritize-'+view,1500);
      const targetPoint = await act(priorityTarget);
      assert.equal(await state('priority'),'W1-06');
      assert.equal(await js(`document.querySelector('${priorityTarget}').getAttribute('aria-pressed')`),'true');
      if (live) {
        assert.equal(await running(),true,'Selecting a house resumes live dispatch');
        await waitForMinute(18);
        assert.equal(await running(),true,'Later route contests leave the clock running');
        assert.equal(await hidden('ops-shop'),false,'Shop is available again after choosing');
        await act('#play');
      } else {
        assert.equal(await hidden('ops-shop'),false,'Manual dispatch keeps the shop available');
        await act('#clock-step');
      }
      assert.equal(await state('priority'),null);
      assert.equal(await js("Boolean(document.querySelector('.ops-target:not([hidden])[aria-pressed=true]'))"),false);
      assert.match(await text('ops-status'),/W1-06/);
      await shot('priority-pickup-'+view,1500);
      assert.deepEqual(await state("orders.filter(o=>o.id==='W1-06').map(o=>[o.rider,o.dispatchedAt])"),[['C2',16]]);
      assert.equal(await state('staff'),2,'Prioritizing a house changes dispatch without calling another rider');
      await advanceTo(120);
      assert.equal(await state("orders.find(o=>o.id==='W1-06').outcome"),'ontime');
      assert.equal(await state('waveStats[0].ontime'),5);
      assert.match(await text('up-hint'),/Priority pickup|우선 픽업/);
      return targetPoint;
    }
    for (const width of [320,390]) {
      for (const locale of ['en','ko']) {
        await phone(width);
        await c('Emulation.setTouchEmulationEnabled',{enabled:true});
        await navigate('?seed=42');
        await selectLanguage(locale,true);
        const view = locale+'-'+width;
        const tap = selector => input(selector,true);
        assert.equal(await hidden('start-screen'),false);
        assert.match(await text('start-goal'),locale==='ko'?/봉투/:/bags/i);
        await checkLayout(clockButtons+',#start-game,#settings-toggle,#clock-step');
        await checkClosedSettings();
        await shot('start-'+view);
        const startPoint = await tap('#start-game');
        assert.equal(await hidden('start-screen'),true);
        await tap('#play');
        assert.equal(await running(),false);
        assert.match(await text('ops-shop'),/2\/5/);
        assert.match(await text('ops-shop'),locale==='ko'?/2분 후/:/2 min/i);
        assert.match(await text('ops-shop'),/0\.55/);
        await checkTextFit('#ops-shop','small');
        await tap('#settings-toggle');
        assert.equal(await settingsOpen(),true);
        assert.match(await text('settings-toggle'),locale==='ko'?/운영 조정/:/Shift settings/i);
        await checkLayout('#staff-up,#staff-down,#eta-up,#eta-down,#help,#mute');
        await tap('#staff-up');
        assert.equal(await js("['ops-shop','staff-up'].every(id=>document.getElementById(id).disabled)"),true);
        assert.match(await text('ops-shop'),locale==='ko'?/합류 중/:/joining/i);
        assert.match(await text('ops-shop'),/3\/5/);
        await click('ops-shop');
        await click('staff-up');
        await tap('#eta-up');
        assert.deepEqual(await js('[__rush.state.staff,__rush.state.buffer]'),[3,1]);
        await shot('settings-'+view);
        await tap('#staff-down');
        await tap('#eta-down');
        assert.deepEqual(await js('[__rush.state.staff,__rush.state.buffer]'),[2,0]);
        await tap('#settings-toggle');
        await checkClosedSettings();
        await tap('#speed-fast');
        assert.equal(await pressed('speed-fast'),'true');
        await tap('#clock-step');
        assert.equal(await state('minute'),1);
        await advanceTo(9);
        assert.equal(await hidden('ops-choice'),false);
        assert.equal(await hidden('ticket'),true,'Ordinary orders do not need a ticker');
        await checkLayout('#ops-call,#ops-keep,#clock-step');
        await checkIncoming(locale);
        await checkPayroll(locale);
        await shot('choice-'+view);
        const surgePoint = await tap(width===320?'#ops-keep':'#ops-call');
        assert.equal(await hidden('ops-choice'),true);
        assert.equal(await state('staff'),width===320?2:3);
        await tap('#settings-toggle');
        await tap('#help');
        assert.equal(await hidden('rules'),false);
        await tap('#rules-close');
        assert.equal(await js('document.activeElement.id'),'help');
        assert.equal(await running(),false);
        await tap('#settings-toggle');
        await checkClosedSettings();
        if (width===320) {
          await waitForRouteDecision(tap,locale);
        } else {
          await navigate('?seed=42');
          await tap('#clock-step');
        }
        const targetPoint = await prioritizeHouse(tap,view,width===320);
        console.log('Touch centers in CSS px',view,JSON.stringify({start:startPoint,surge:surgePoint,house1:targetPoint}));
      }
    }
    await c('Emulation.setTouchEmulationEnabled',{enabled:false});
    await desktop();
    await navigate('?seed=42');
    await selectLanguage('en');
    assert.equal(await hidden('start-screen'),false);
    assert.equal(await state('minute'),0);
    assert.match(await text('start-goal'),/deliver on time/i);
    await checkLayout(clockButtons+',#start-game,#settings-toggle,#clock-step');
    assert.equal(await js("document.querySelectorAll('#map [data-town-shop]').length"),1);
    assert.equal(await js("document.querySelectorAll('#map [data-town-stop]').length"),3);
    await shot('start-desktop');
    await sleep(1300);
    assert.equal(await state('minute'),0,'Ready screen never advances time');
    assert.equal(await pressed('speed-normal'),'true');
    await input('#start-game');
    const firstNormal = await waitForMinute(1);
    const normal = (await waitForMinute(2)) - firstNormal;
    assert(normal>=1000 && normal<=1700,'1× interval: '+normal+' ms');
    await input('#speed-fast');
    const firstFast = await waitForMinute(3);
    const fast = (await waitForMinute(4)) - firstFast;
    assert(fast>=460 && fast<=920,'2× interval: '+fast+' ms');
    await input('#play');
    assert.equal(await running(),false);
    const pausedAt = await state('minute');
    await sleep(700);
    assert.equal(await state('minute'),pausedAt,'Header pause stops clock');
    await input('#clock-step');
    assert.equal(await state('minute'),pausedAt+1);
    assert.equal(await running(),false,'+1 min leaves clock paused');
    await advanceTo(8);
    await input('#play');
    await waitForMinute(9);
    assert.equal(await hidden('ops-choice'),false);
    await checkLayout('#ops-call,#ops-keep,#clock-step');
    await checkIncoming('en');
    await checkPayroll('en');
    await sleep(700);
    assert.equal(await state('minute'),9,'An automatic surge holds for input');
    await shot('choice-desktop');
    await input('#ops-call');
    assert.equal(await state('staff'),3);
    assert.equal(await hidden('ops-choice'),true);
    assert.match(await text('ops-status'),/C3/);
    assert.match(await text('payroll'),/1\.10/,'Rider wage does not start before joining');
    assert.equal(await running(),true,'An automatic surge resumes at selected speed after choice');
    assert.equal(await pressed('speed-fast'),'true');
    await waitForMinute(10);
    await input('#settings-toggle');
    await input('#help');
    assert.equal(await hidden('rules'),false);
    assert.equal(await running(),false);
    await input('#rules-close');
    assert.equal(await running(),false);
    assert.equal(await js('document.activeElement.id'),'help');
    await input('#settings-toggle');
    await advanceTo(12);
    assert.match(await text('ops-status'),/W1-04/);
    assert.match(await text('payroll'),/1\.65/,'Payroll includes the joined rider');
    await shot('pickup-desktop');
    await input('#settings-toggle');
    assert.equal(await settingsOpen(),true);
    assert.deepEqual(await advanceTo(120),[],'Lunch decision occurs once');
    const orderOutcome = () => js("(()=>{const o=__rush.state.orders.find(o=>o.id==='W1-04');return [o.rider,o.calledAt,o.dispatchedAt,o.outcome,o.payout]})()");
    const callOutcome = await orderOutcome();
    assert.deepEqual(callOutcome,['C3',9,11,'ontime',9.5]);
    await input('#skip');
    assert.equal(await state('wave'),1);
    assert.equal(await state('minute'),0);
    assert.equal(await hidden('start-screen'),true);
    assert.equal(await running(),false,'Next wave waits for player input');
    await checkClosedSettings();
    assert.deepEqual(await advanceTo(120),[8],'One evening surge decision');
    await input('#skip');
    await advanceTo(8);
    await checkIncoming('en',4);
    await input('#settings-toggle');
    assert.equal(await settingsOpen(),true);
    assert.deepEqual(await advanceTo(120),[8],'One winter surge decision');
    await input('#retry');
    await checkClosedSettings();
    assert.equal(await hidden('start-screen'),false);
    assert.equal(await pressed('speed-normal'),'true');
    assert.deepEqual(await js('[__rush.state.minute,__rush.state.staff,__rush.state.buffer,__rush.state.cash]'),[0,2,0,30]);
    await input('#clock-step');
    assert.equal(await hidden('start-screen'),true);
    assert.equal(await state('minute'),1);
    await advanceTo(9);
    await input('#ops-keep');
    assert.equal(await running(),false,'Manual surge leaves the clock paused after choice');
    await waitForRouteDecision();
    await input('#play');
    assert.equal(await state('priority'),null,'Play keeps queue order');
    await waitForMinute(17);
    await input('#play');
    assert.deepEqual(await advanceTo(120),[]);
    const keepOutcome = await orderOutcome();
    assert.deepEqual(keepOutcome,['C1',null,12,'late',5.5]);
    assert.equal(await state("orders.find(o=>o.id==='W1-06').dispatchedAt"),19);
    assert.equal(await state('waveStats[0].ontime'),4);
    await input('#skip');
    await advanceTo(120);
    await input('#skip');
    await advanceTo(120);
    await input('#retry');
    await input('#clock-step');
    await waitForRouteDecision();
    const targetPoint = await prioritizeHouse(input,'desktop',true);
    console.log('Mouse center in CSS px for house 1',JSON.stringify(targetPoint));
    await input('#skip');
    await advanceTo(120);
    await input('#skip');
    await advanceTo(120);
    assert.match(await text('result-story'),/Priority pickup/);
    console.log(`Clock intervals ${normal} ms at 1× and ${fast} ms at 2×. Seed 42 W1-04 call ${JSON.stringify(callOutcome)}, keep ${JSON.stringify(keepOutcome)}. Both locale layouts and touch actions passed at 320 and 390 CSS px.`);

    await navigate('?seed=42');
    assert.equal(await js('document.documentElement.lang'),'en');
    assert.equal(await text('wave-title'),'Lunch');
    assert.equal(await text('staff'),'2/5');
    assert.equal(await hidden('twist'),true,'Warm-up has no neutral modifier pill');
    await checkClosedSettings();
    assert.equal(await js("Boolean(document.querySelector('#neck,#kpi-on,#kpi-late'))"),false);
    assert.equal(await hidden('ticket'),true,'No unneeded order ticker at start');
    assert.equal(await js("document.querySelectorAll('#wave-dots span').length"),3);
    await input('#start-game');
    await input('#play');
    // Measure visible ongoing HUD at minute zero, outside contextual cards and receipts.
    const words = await js("[...document.querySelectorAll('#hud,.dispatch-strip,#settings-toggle')].map(n=>n.innerText).join(' ').split(/\\s+/).filter(Boolean).length");
    assert(words <= 30, 'HUD word count '+words);
    await input('#ops-shop');
    await input('#settings-toggle');
    await input('#eta-up');
    assert.equal(await text('staff'),'3/5');assert.equal(await text('buffer'),'+1min');
    await click('play');
    for(let i=0;i<20&&!(await js('window.__rush.state.minute>1'));i++)await sleep(150);
    assert(await js('window.__rush.state.minute>1'),'Real clock advances');
    assert(await js('window.RushAudio.unlocked'),'Audio unlocks on first interaction');
    for(let i=0;i<20&&!(await js('window.RushAudio.musicPlaying'));i++)await sleep(150);
    assert(await js('window.RushAudio.musicPlaying'),'Background music starts after the first click');
    const decoded = await js(`Promise.all(['click','up','down','select','ontime','late','early','miss','surge','upgrade','clear','win','lose','bgm'].map(n=>new Promise(ok=>{const a=new Audio('assets/audio/'+n+'.ogg');a.oncanplaythrough=()=>ok(true);a.onerror=()=>ok(n);a.load();setTimeout(()=>ok(n+'?'),4000);})))`);
    assert.deepEqual(decoded.filter(x=>x!==true),[],'All audio files decode');
    await click('play');
    const paused=await js('window.__rush.state.minute'); await sleep(1300);
    assert.equal(await js('window.__rush.state.minute'),paused,'Pause stops the clock');
    const pops = await js(`(()=>{const $=id=>document.getElementById(id),S=()=>window.__rush.state,choices=[];
      let most=0;for(let n=0;n<10;n++){${stepPastChoice}most=Math.max(most,document.querySelectorAll('#fx .pop').length)}return most})()`);
    assert(pops>0,'Delivery popups appear');
    assert.match(await text('ticket'),/ETA|promise/i);
    await input('#settings-toggle');
    await checkClosedSettings();
    await shot('play-desktop');
    const cash=await text('cash');
    await js("Object.assign(document.querySelector('#language'),{value:'ko'}).dispatchEvent(new Event('change'))");
    assert.equal(await text('cash'),cash,'Language does not reset the run');
    assert.equal(await text('wave-title'),'점심');
    await input('#settings-toggle');
    await input('#help'); assert.equal(await hidden('rules'),false);
    assert.match(await text('rules-list'),/정시/);
    await input('#rules-close'); assert.equal(await hidden('rules'),true);
    await input('#mute'); assert.equal(await js('window.RushAudio.muted'),true); await input('#mute');
    await input('#settings-toggle');
    await js("Object.assign(document.querySelector('#language'),{value:'en'}).dispatchEvent(new Event('change'))");
    await phone();
    assert(await js('document.documentElement.scrollWidth<=innerWidth'),'No horizontal scroll on phone');
    await shot('play-mobile');
    await phone(320);
    await shot('play-en-320');
    await desktop();
    // A call just before a surge locks every entry point until the rider arrives.
    await navigate('?seed=42');
    await advanceTo(8);
    await input('#ops-shop');
    await click('clock-step');
    assert.equal(await hidden('ops-choice'),false);
    assert(await js(dom('ops-call')+'.disabled'));
    await click('ops-call');
    assert.equal(await state('staff'),3);
    await input('#ops-keep');
    assert(await js(dom('ops-shop')+'.disabled'));
    await click('clock-step');
    await input('#ops-shop');
    assert.equal(await state('staff'),4,'Recruitment unlocks at arrival');
    await advanceTo(12);
    await input('#ops-shop');
    await advanceTo(14);
    assert.equal(await state('staff'),5);
    assert(await js(dom('ops-shop')+'.disabled'),'Roster cap still applies after arrival');
    assert.match(await text('ops-shop'),/5\/5/);

    // Finish wave 1 (seed 42 winning line: 2 riders +1, Rider pool, 5 +2, skip, 6 +2).
    await navigate('?seed=42');
    await playWave(2,1);
    assert.equal(await hidden('upgrade'),false,'Wave-end overlay');
    assert.match(await text('up-title'),/Wave 1 clear/);
    assert.match(await text('up-stats'),/wages/i);
    assert.equal(await js("document.querySelectorAll('#cards button').length"),3);
    assert.match(await text('cards'),/→/,'Cards show predicted effect');
    assert.match(await text('up-next'),/Road closures/);
    assert((await text('up-hint')).length>0,'Wave summary explains the outcome');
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
    assert.match(await text('result-stats'),/wages/i);
    assert((await text('result-story')).length>0,'Result preserves the run receipt');
    await shot('results-desktop');
    await click('retry');
    for (let w=0;w<3;w++) {
      await advanceTo(120);
      if (w<2) await click('skip');
    }
    assert.equal(await text('result-title'),'Contract missed');
    await navigate('?seed=1');
    await checkClosedSettings();
    await input('#start-game');
    await input('#play');
    for (const [minute,choice,upgrade] of [[9,'#ops-call','infra'],[8,'#ops-call','fleet'],[8,'#ops-keep',null]]) {
      await checkClosedSettings();
      await advanceTo(minute);
      await input(choice);
      await advanceTo(120);
      if (upgrade) {
        await sleep(350);
        await input(`[data-upgrade=${upgrade}]`);
      }
    }
    assert.equal(await settingsOpen(),false,'Shift settings stay closed through the end');
    assert.equal(await text('result-title'),'Contract met!');
    const closedSettingsResult = await js(`(() => {
      const s=__rush.state, {ontime,late,settled}=DispatchRush.metrics(s,true);
      return {ontime,late,settled,cash:s.cash,buffer:s.buffer};
    })()`);
    assert.deepEqual(closedSettingsResult,{ontime:29,late:7,settled:37,cash:39.05,buffer:0});
    await shot('closed-settings-win-desktop');
    console.log('Seed 1 win with Shift settings closed',JSON.stringify(closedSettingsResult));

    assert.deepEqual(errors,[],'No uncaught browser exceptions');
    console.log('Chrome file:// passed: clock and pause, optional Shift settings, popups, both locales, rules overlay, phone layout, wave-end summary with predicted cards, paid upgrade, win and loss, audio unlock, music, 14 audio files decode, mute.');
  } finally {
    ws?.close();
    if (chrome.exitCode===null && chrome.signalCode===null) {
      const exited=once(chrome,'exit').catch(()=>{});
      chrome.kill();await Promise.race([exited,sleep(3000)]);
    }
    await rm(profile,{recursive:true,force:true}).catch(()=>{});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
