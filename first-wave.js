// Dispatch Rush UI: renders the sim, runs the clock, plays feedback.
(() => {
'use strict';
const E = window.DispatchRush, art = window.OutpostArt, sound = () => window.RushAudio;
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed') ? Number(params.get('seed')) : null;
const newSeed = () => fixedSeed ?? 42;
function firstWave() { return E.newGame(newSeed(), 2); }
let lang = 'en';
try { if (localStorage.getItem('dispatch-rush:language') === 'ko') lang = 'ko'; } catch {}
let s = firstWave(), actions = [], timer = null, lastPhase = 'playing';
const seen = new WeakSet();

// ---------- copy (kept short on purpose) ----------
const COPY = {
  en: {
    waves: ['Lunch', 'Evening rush', 'Winter rain'], wave: 'Wave',
    twist: { calm: 'Calm', kitchen: 'Kitchen jam', traffic: 'Traffic', storm: 'Road closures' },
    twistSub: { calm: 'warm-up', kitchen: '+2 min prep', traffic: '+2 min travel', storm: '0–4 min closures' },
    start: 'Start', resume: 'Run', pause: 'Pause', next: 'Next', skip: 'Skip',
    kitchen: 'Kitchen', riders: 'Riders', promise: 'Promise',
    clear: n => 'Wave ' + n + ' clear', hint: { prep: 'Kitchen backed up', riders: 'Not enough riders', promise: 'Promises too tight', none: 'Clean wave!' },
    answer: (t, u) => t + ' next → ' + u,
    up: { infra: 'Depot', fleet: 'Rider pool', science: 'Data' },
    upSub: { infra: '+1 prep lane', fleet: 'cap +2 · wage −20%', science: 'sees closures & riders' },
    won: 'Contract met!', lost: 'Contract missed', retry: 'New run', rulesTitle: 'How to play', close: 'Got it',
    rules: [
      ['check', 'On time = arrive 3 min before to 1 min after the promise.'],
      ['cross', 'Late = after that, or never delivered.'],
      ['coin', 'Early is not on time, and long promises pay less.'],
      ['rider', 'Call one rider at a time. Wages start when they join, even while idle.'],
      ['clock', 'Promise changes apply to new orders.'],
      ['data', 'After the first rush, try the same orders again.'],
    ],
    seed: n => 'Run seed ' + n, surge: 'Rush!', shortfall: 'Low cash: rider sent home', grace: 'Last orders',
    joining: 'joining', early: 'early', minute: 'min', shop: 'Shop', bags: 'bags waiting', destination: 'Delivery', staffLabel: 'Riders', promiseLabel: 'New promises', mapKey: 'Bags at shop = orders waiting · arrows = delivery', waiting: n => n + (n === 1 ? ' order' : ' orders') + ' at the shop', joined: n => n + ' rider(s) joining', nextPromise: n => 'New orders: promise ' + signed(n) + ' min; existing promises stay', pickup: (id, m) => id + ' picked up at min ' + m, result: 'First rush complete', retrySame: 'Try the same rush again', calls: 'Rider changes', noCalls: 'No rider changes', pickups: 'Pickups', noPickups: 'No pickups', at: 'min', orderPromise: (id, p) => id + ' promised by min ' + p,
  },
  ko: {
    waves: ['점심', '퇴근길 피크', '겨울비'], wave: '웨이브',
    twist: { calm: '평온', kitchen: '주방 정체', traffic: '교통 체증', storm: '도로 통제' },
    twistSub: { calm: '몸풀기', kitchen: '조리 +2분', traffic: '이동 +2분', storm: '통제 0–4분' },
    start: '시작', resume: '진행', pause: '일시정지', next: '다음', skip: '건너뛰기',
    kitchen: '주방', riders: '라이더', promise: '약속',
    clear: n => '웨이브 ' + n + ' 완료', hint: { prep: '주방이 밀렸어요', riders: '라이더가 부족해요', promise: '약속이 빡빡해요', none: '깔끔한 웨이브!' },
    answer: (t, u) => '다음: ' + t + ' → ' + u,
    up: { infra: '보급소', fleet: '라이더 풀', science: '예측 데이터' },
    upSub: { infra: '조리 라인 +1', fleet: '한도 +2 · 임금 −20%', science: '통제·라이더 반영' },
    won: '계약 달성!', lost: '계약 미달', retry: '새 런', rulesTitle: '플레이 방법', close: '알겠어요',
    rules: [
      ['check', '정시 = 약속 3분 전 ~ 1분 후 도착.'],
      ['cross', '지각 = 그보다 늦거나 미배송.'],
      ['coin', '이른 도착은 정시가 아니고, 긴 약속은 운임이 줄어요.'],
      ['rider', '한 명씩 호출할 수 있어요. 합류하면 주문을 기다리는 동안에도 임금을 받아요.'],
      ['clock', '약속 변경은 새 주문부터 적용돼요.'],
      ['data', '첫 러시가 끝나면 같은 주문으로 다시 해볼 수 있어요.'],
    ],
    seed: n => '런 시드 ' + n, surge: '주문 폭주!', shortfall: '잔액 부족: 라이더 귀가', grace: '마지막 주문',
    joining: '합류 중', early: '이른', minute: '분', shop: '가게', bags: '봉투 대기', destination: '배달', staffLabel: '라이더', promiseLabel: '새 주문 약속', mapKey: '가게 앞 봉투 = 대기 주문 · 화살표 = 배달 방향', waiting: n => '가게 앞 주문 ' + n + '건', joined: n => '라이더 ' + n + '명 합류 중', nextPromise: n => '새 주문 약속 ' + signed(n) + '분; 기존 약속 유지', pickup: (id, m) => id + ' 픽업 ' + m + '분', result: '첫 러시 종료', retrySame: '같은 러시 다시 하기', calls: '라이더 변경', noCalls: '라이더 변경 없음', pickups: '픽업', noPickups: '픽업 없음', at: '분', orderPromise: (id, p) => id + ' 약속 ' + p + '분',
  },
};
const T = () => COPY[lang];
const answerFor = { kitchen: 'infra', traffic: 'fleet', storm: 'science' };
const causeIcon = { prep: 'kitchen', riders: 'rider', promise: 'clock' };

// ---------- pixel icons (8x8 bitmaps, drawn in currentColor) ----------
const ICONS = {
  check: ['........', '......##', '.....##.', '#...##..', '##.##...', '.###....', '..#.....', '........'],
  cross: ['##....##', '.##..##.', '..####..', '...##...', '..####..', '.##..##.', '##....##', '........'],
  coin: ['..####..', '.#....#.', '#..##..#', '#.##...#', '#...##.#', '#..##..#', '.#....#.', '..####..'],
  rider: ['...##...', '..####..', '...##...', '.######.', '...##...', '..####..', '.#....#.', '#.#..#.#'],
  clock: ['..####..', '.#..#.#.', '#...#..#', '#...###.', '#......#', '.#....#.', '..####..', '........'],
  kitchen: ['..#..#..', '...#..#.', '........', '########', '.######.', '.######.', '.######.', '..####..'],
  data: ['......##', '......##', '...##.##', '...##.##', '##.##.##', '##.##.##', '##.##.##', '########'],
  sound: ['...#....', '..##..#.', '####.#..', '####.#.#', '####.#.#', '####.#..', '..##..#.', '...#....'],
  muted: ['...#....', '..##....', '####.#.#', '####..#.', '####.#.#', '####....', '..##....', '...#....'],
  calm: ['#..#..#.', '.#.#.#..', '..###...', '#######.', '..###...', '.#.#.#..', '#..#..#.', '........'],
  traffic: ['........', '..####..', '.#....#.', '########', '#.####.#', '########', '.##..##.', '........'],
  storm: ['...##...', '...##...', '..####..', '..#..#..', '.######.', '.#....#.', '########', '........'],
  road: ['#..##..#', '#......#', '#..##..#', '#......#', '#..##..#', '#......#', '#..##..#', '#......#'],
};
function icon(name, cls = '') {
  const rows = ICONS[name] || ICONS.check;
  let rects = '';
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#') rects += `<rect x="${x}" y="${y}" width="1" height="1"/>`; }));
  return `<svg class="px ${cls}" viewBox="0 0 8 8" shape-rendering="crispEdges" fill="currentColor" aria-hidden="true">${rects}</svg>`;
}
function paintIcons(root = document) { root.querySelectorAll('i[data-icon]').forEach(n => { if (n.dataset.done !== n.dataset.icon) { n.innerHTML = icon(n.dataset.icon); n.dataset.done = n.dataset.icon; } }); }

// ---------- helpers ----------
const pct = x => x == null ? '—' : Math.round(x * 100) + '%';
const signed = x => (x > 0 ? '+' : '') + x;
const sv = (tag, props) => { const x = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) x.setAttribute(k, v); return x; };
const coords = [[135, 113], [190, 288], [432, 308], [558, 192], [370, 164], [480, 89]];
const roads = [[0, 4], [0, 1], [1, 2], [2, 4], [4, 5], [5, 3], [2, 3]];
const twistOf = w => E.modifierFor(s.seed, w);
const sfx = name => sound()?.play(name);

// ---------- map ----------
function paintMap(ready_bags) {
  const svg = sv('svg', { viewBox: '0 0 660 388', role: 'img', 'aria-label': 'Delivery district' });
  art.terrain(svg);
  const tw = twistOf(s.wave);
  for (const [a, b] of roads) art.road(svg, { a, b, minutes: 0 }, coords[a], coords[b], tw === 'storm' && a === 2 && b === 3, s.riders.some(r => s.orders.find(o => o.id === r.job)?.region === b - 1 && a === 0), '');
  art.landmark(svg, { type: 'depot', name: '' }, ...coords[0], true, ready_bags > 0);
  for (let i = 0; i < 3; i++) art.landmark(svg, { type: 'shelter', name: '' }, ...coords[i + 1], false, false);
  if (E.profiles[s.wave].weather) {
    const r = sv('g', { opacity: '.3', 'aria-hidden': 'true' });
    for (let i = 0; i < 40; i++) { const x = (i * 67 + s.minute * 19) % 660, y = (i * 43 + s.minute * 11) % 388; r.append(sv('path', { d: 'M' + x + ' ' + y + 'l-4 9', stroke: '#b5e4f2', 'stroke-width': 1 })); }
    svg.append(r);
  }
  const label = (x, y, value) => { const n = sv('text', { x, y, 'text-anchor': 'middle' }); n.textContent = value; svg.append(n); };
  label(coords[0][0], coords[0][1] + 58, T().shop + ' · ' + ready_bags + ' ' + T().bags);
  for (let i = 1; i <= 3; i++) label(coords[i][0], coords[i][1] + 40, T().destination + ' ' + i);
  // One bag per order at the shop.
  for (let i = 0; i < Math.min(ready_bags, 10); i++) svg.append(sv('rect', { x: coords[0][0] - 30 + (i % 5) * 9, y: coords[0][1] + 34 + Math.floor(i / 5) * 9, width: 7, height: 7, fill: i < 3 ? '#ffd285' : '#ff9d86', stroke: '#152639', 'stroke-width': 1 }));
  s.riders.filter(r => !r.benched || r.job).forEach((r, i) => {
    let [x, y] = coords[0];
    const order = s.orders.find(o => o.id === r.job);
    if (order) { const dest = coords[order.region + 1], k = (s.minute - order.dispatchedAt) / Math.max(1, r.openAt - order.dispatchedAt); x += (dest[0] - x) * Math.min(1, k); y += (dest[1] - y) * Math.min(1, k); }
    else { x += i % 2 ? 29 : -29; y += i * 14 - 40; }
    if (order) { const dest = coords[order.region + 1]; const line = sv('line', { x1: x, y1: y, x2: x + (dest[0] - x) * .28, y2: y + (dest[1] - y) * .28, stroke: '#fff2b8', 'stroke-width': 4, 'stroke-dasharray': '5 3' }); svg.append(line); const angle = Math.atan2(dest[1] - y, dest[0] - x); const endX = x + (dest[0] - x) * .28, endY = y + (dest[1] - y) * .28; svg.append(sv('path', { d: `M${endX - 10 * Math.cos(angle - .55)} ${endY - 10 * Math.sin(angle - .55)} L${endX} ${endY} L${endX - 10 * Math.cos(angle + .55)} ${endY - 10 * Math.sin(angle + .55)}`, fill: 'none', stroke: '#fff2b8', 'stroke-width': 4 })); }
    art.courier(svg, { id: r.id, status: r.job ? 'active' : 'idle', name: 'Rider ' + r.id.slice(1) }, i, x, y, r.job ? 'busy' : r.openAt > s.minute ? 'joining' : 'ready');
  });
  $('map').replaceChildren(svg);
}

// Floating "+9 ✓" at the destination, plus a ring pulse.
function popup(e) {
  const at = e.region == null ? coords[0] : coords[e.region + 1];
  const n = document.createElement('div');
  const kind = e.outcome === 'ontime' ? 'good' : e.outcome === 'early' ? 'early' : 'bad';
  n.className = 'pop ' + kind;
  n.style.left = (at[0] / 660 * 100) + '%'; n.style.top = (at[1] / 388 * 100) + '%';
  n.innerHTML = icon(e.outcome === 'ontime' ? 'check' : e.outcome === 'early' ? 'clock' : 'cross') + (e.payout ? '<b>+' + Math.round(e.payout) + '</b>' : '');
  const ring = document.createElement('div');
  ring.className = 'ring ' + kind; ring.style.left = n.style.left; ring.style.top = n.style.top;
  $('fx').append(n, ring);
  setTimeout(() => { n.remove(); ring.remove(); }, 1300);
}
function toast(text, cls = '') {
  const n = $('toast'); n.textContent = text; n.className = 'toast show ' + cls;
  clearTimeout(toast.t); toast.t = setTimeout(() => { n.className = 'toast'; }, 1400);
}
function bump(id) { const n = $(id); n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); }

// Handle sim events we have not seen yet: popups, sounds, toasts.
function feedback() {
  const fresh = s.events.filter(e => !seen.has(e)).reverse();
  for (const e of fresh) {
    seen.add(e);
    if (e.type === 'result') { popup(e); sfx(e.outcome === 'ontime' ? 'ontime' : e.outcome === 'early' ? 'early' : e.outcome === 'undelivered' ? 'miss' : 'late'); bump(e.outcome === 'ontime' ? 'kpi-on' : 'kpi-late'); }
    else if (e.type === 'surge') { toast(T().surge, 'warn'); sfx('surge'); }
    else if (e.type === 'shortfall') { toast(T().shortfall, 'warn'); sfx('miss'); }
    else if (e.type === 'waveEnd') sfx(s.phase === 'finished' ? (s.won ? 'win' : 'lose') : 'clear');
  }
}

// ---------- live bottleneck meters ----------
function pressures() {
  const open = s.orders.filter(o => o.wave === s.wave && o.outcome === null);
  const prepping = open.filter(o => o.rider === null && o.ready > s.minute).length;
  const waitingRider = open.filter(o => o.rider === null && o.ready <= s.minute).length;
  const recent = s.orders.filter(o => o.wave === s.wave && o.arrivedAt != null).slice(-5);
  const slip = recent.length ? recent.reduce((a, o) => a + (o.arrivedAt - o.promise), 0) / recent.length : -1;
  return {
    prep: Math.min(1, prepping / (2 * s.lanes.length + 1)),
    riders: Math.min(1, waitingRider / 3),
    promise: Math.max(0, Math.min(1, (slip + 1) / 4)),
  };
}
function renderNeck() {
  const p = pressures(), t = T();
  const worst = Object.entries(p).sort((a, b) => b[1] - a[1])[0];
  $('neck').innerHTML = ['prep', 'riders', 'promise'].map(k =>
    `<div class="neck-row ${worst[0] === k && worst[1] >= .5 ? 'hot' : ''}" title="${t[k === 'prep' ? 'kitchen' : k]}">${icon(causeIcon[k])}<div class="bar"><span style="width:${Math.round(p[k] * 100)}%"></span></div></div>`).join('');
}

// ---------- wave-end and results ----------
function causeBar(c) {
  const total = c.prep + c.riders + c.promise;
  if (!total) return `<div class="cause-bar empty">${icon('check')}</div>`;
  return '<div class="cause-bar">' + ['prep', 'riders', 'promise'].filter(k => c[k]).map(k =>
    `<span class="c-${k}" style="flex:${c[k]}">${icon(causeIcon[k])}<b>${c[k]}</b></span>`).join('') + '</div>';
}
function statBlock(on, late, cash, cashLabel) {
  const good = (v, ok) => v == null ? '' : ok ? 'good' : 'bad';
  return `<div class="stat ${good(on, on >= E.contracts.onTime)}">${icon('check')}<b>${pct(on)}</b></div>` +
    `<div class="stat ${good(late, late <= E.contracts.late)}">${icon('cross')}<b>${pct(late)}</b></div>` +
    `<div class="stat coin ${cash < 0 ? 'bad' : ''}">${icon('coin')}<b>${cashLabel}</b></div>`;
}
function renderUpgrade() {
  const t = T(), w = s.waveStats[s.wave], all = E.metrics(s, true);
  $('up-title').textContent = t.clear(s.wave + 1);
  const net = Math.round(w.fares - w.wages);
  $('up-stats').innerHTML = statBlock(all.rateOn, all.rateLate, s.cash, (net >= 0 ? '+' : '') + net);
  $('up-cause').innerHTML = causeBar(w.causes);
  const top = Object.entries(w.causes).sort((a, b) => b[1] - a[1])[0];
  const nextTwist = twistOf(s.wave + 1);
  $('up-hint').textContent = (top[1] ? t.hint[top[0]] : t.hint.none) + ' · ' + t.answer(t.twist[nextTwist], t.up[answerFor[nextTwist]]);
  $('up-next').innerHTML = `<span>${t.next}</span>${icon(nextTwist)}<b>${t.twist[nextTwist]}</b><small>${t.twistSub[nextTwist]}</small>`;
  document.querySelectorAll('[data-upgrade]').forEach(b => {
    const key = b.dataset.upgrade, cost = E.upgrades[key].cost, pv = E.previewUpgrade(s, key);
    b.querySelector('strong').textContent = t.up[key];
    const delta = pv ? Math.round((pv.rateOn - w.rateOn) * 100) : 0;
    b.querySelector('.pred').innerHTML = `<small>${t.upSub[key]}</small><span class="delta ${delta > 0 ? 'good' : ''}">${icon('check')} ${pct(w.rateOn)} → ${pct(pv?.rateOn)}</span>`;
    b.querySelector('em').innerHTML = icon('coin') + cost;
    b.disabled = s.cash < cost;
    b.classList.toggle('pick', key === answerFor[nextTwist]);
  });
  $('skip').textContent = t.skip;
}
function renderResults() {
  const t = T(), a = E.metrics(s, true);
  $('result-title').textContent = t.result;
  $('result-title').className = '';
  const wave = s.waveStats[0];
  const labels = lang === 'ko' ? ['정시', '지각', '라이더 임금', '잔액'] : ['On time', 'Late', 'Rider wages', 'Cash'];
  const values = [wave.ontime + '/' + wave.orders, pct(a.rateLate), '¤' + wave.wages.toFixed(2), '¤' + s.cash.toFixed(2)];
  $('result-stats').innerHTML = labels.map((label, i) =>
    `<div class="stat"><small>${label}</small><b>${values[i]}</b></div>`).join('');
  $('result-cause').innerHTML = s.waveStats.map((w, i) => `<div class="wave-cause"><span>${i + 1}</span>${causeBar(w.causes)}</div>`).join('');
  const calls = actions.filter(a => a.kind === 'staff').map(a => `${a.minute}${t.at}: ${a.value}`).join(' · ') || t.noCalls;
  const pickups = s.orders.filter(o => o.dispatchedAt != null).map(o => `${o.id}: ${o.dispatchedAt}${t.at}`).join(' · ') || t.noPickups;
  $('result-story').textContent = t.calls + ': ' + calls + ' / ' + t.pickups + ': ' + pickups;
  $('retry').textContent = t.retrySame;
}

// ---------- main render ----------
function render() {
  const t = T(), p = E.profiles[s.wave], a = E.metrics(s, true), live = s.phase === 'playing';
  $('wave-dots').innerHTML = [0].map(i => `<span class="${i < s.wave || (i === s.wave && s.phase !== 'playing') ? 'done' : i === s.wave ? 'now' : ''}"></span>`).join('');
  $('wave-title').textContent = t.waves[s.wave];
  const tw = twistOf(s.wave);
  $('twist').innerHTML = `${icon(tw)}<b>${t.twist[tw]}</b><small>${t.twistSub[tw]}</small>`;
  $('twist').className = 'twist t-' + tw;
  // KPI meters: fill = live rate, tick = contract target.
  const kpi = (id, v, target, good) => {
    const n = $(id), on = v == null ? 0 : v;
    n.querySelector('.fill').style.width = Math.round(on * 100) + '%';
    n.querySelector('.tick').style.left = (target * 100) + '%';
    n.classList.toggle('good', v != null && good); n.classList.toggle('bad', v != null && !good);
  };
  $('on-rate').textContent = pct(a.rateOn); $('late-rate').textContent = pct(a.rateLate);
  kpi('kpi-on', a.rateOn, E.contracts.onTime, a.rateOn >= E.contracts.onTime);
  kpi('kpi-late', a.rateLate, E.contracts.late, a.rateLate <= E.contracts.late);
  $('cash').textContent = Math.round(s.cash);
  $('cash').parentElement.classList.toggle('bad', s.cash < 0);
  const left = Math.max(0, 1 - s.minute / p.minutes);
  $('timer-fill').style.width = (left * 100) + '%';
  $('timer-fill').parentElement.classList.toggle('grace', s.minute > p.minutes && live);
  $('map-key').textContent = t.mapKey;
  $('staff-label').textContent = t.staffLabel; $('promise-label').textContent = t.promiseLabel;
  const {pending, delay, rate} = E.recruitment(s);
  const waiting = s.orders.filter(o => o.outcome === null && o.rider === null && o.ready <= s.minute).length;
  const lastPickup = s.orders.filter(o => o.dispatchedAt != null).slice(-1)[0];
  const latestOrder = s.orders[s.orders.length - 1];
  $('live-feedback').textContent = [t.waiting(waiting), pending ? t.joined(1) : '', t.nextPromise(s.buffer), latestOrder ? t.orderPromise(latestOrder.id, latestOrder.promise) : '', lastPickup ? t.pickup(lastPickup.id, lastPickup.dispatchedAt) : ''].filter(Boolean).join(' · ');
  // Controls.
  $('staff').textContent = s.staff + '/' + E.cap(s);
  $('crew').innerHTML = s.riders.filter(r => !r.benched || r.job !== null).map(r => `<span class="${r.job ? 'busy' : r.openAt > s.minute ? 'joining' : 'idle'}"></span>`).join('');
  $('buffer').textContent = signed(s.buffer) + t.minute;
  const early = a.early;
  $('buffer-cost').textContent = early ? t.early + ' ' + early : '';
  for (const id of ['play', 'clock-step']) $(id).disabled = !live;
  const capped = s.staff >= E.cap(s);
  $('staff-down').disabled = !live || s.staff <= 1;
  $('staff-up').disabled = !live || !!pending || capped;
  const ko = lang === 'ko';
  const wage = '¤' + rate.toFixed(2);
  let terms;
  if (pending) {
    const left = pending.openAt - s.minute;
    terms = ko ? `1명 합류 중 · ${left}분 남음` : `1 joining · ${left} min left`;
  } else if (capped) {
    terms = ko ? '라이더 한도 도달' : 'Roster full';
  } else if (s.riders[s.staff]?.job != null) {
    terms = ko ? `이미 임금 지급 중 · 배달 후에도 ${wage}/분` : `Already paid · ${wage}/min after delivery`;
  } else if (delay === 0) {
    terms = ko ? `즉시 합류 · +${wage}/분` : `Joins now · +${wage}/min`;
  } else {
    terms = ko ? `${delay}분 후 합류 · 이후 +${wage}/분` : `Joins in ${delay} min · then +${wage}/min`;
  }
  $('recruit-terms').textContent = terms;
  $('eta-down').disabled = !live || s.buffer <= -3; $('eta-up').disabled = !live || s.buffer >= 3;
  $('play').textContent = timer !== null ? t.pause : s.minute === 0 ? t.start : t.resume;
  $('play').classList.toggle('running', timer !== null);
  renderNeck();
  paintMap(waiting);
  feedback();
  $('mute').querySelector('i').dataset.icon = sound()?.muted ? 'muted' : 'sound';
  paintIcons();
  $('upgrade').hidden = true;
  $('results').hidden = s.phase === 'playing';
  if (s.phase !== 'playing') renderResults();
  if (lastPhase !== s.phase && s.phase !== 'playing') document.querySelector('#results button:not(:disabled)')?.focus({ preventScroll: true });
  if (lastPhase !== 'playing' && s.phase === 'playing') toast(t.twist[tw] + ' · ' + t.twistSub[tw]);
  lastPhase = s.phase;
}
function renderRules() {
  const t = T();
  $('rules-title').textContent = t.rulesTitle;
  $('rules-list').innerHTML = t.rules.map(([ic, text]) => `<li>${icon(ic)}<span>${text}</span></li>`).join('');
  $('seed-line').textContent = t.seed(s.seed);
  $('rules-close').textContent = t.close;
}

// ---------- clock ----------
function loop() { stop(); timer = setInterval(tick, 700); render(); }
function stop() { if (timer !== null) clearInterval(timer); timer = null; }
function tick() { E.step(s); if (s.phase !== 'playing') stop(); render(); }

function changeLang() {
  document.documentElement.lang = lang;
  $('language').value = lang;
  for (const [id, en, ko] of [['staff-down', 'Fewer riders', '라이더 줄이기'], ['staff-up', 'More riders', '라이더 늘리기'], ['eta-down', 'Shorter promises', '약속 줄이기'], ['eta-up', 'Longer promises', '약속 늘리기'], ['help', 'How to play', '플레이 방법'], ['mute', 'Sound', '소리']])
    $(id).setAttribute('aria-label', lang === 'ko' ? ko : en);
  renderRules(); render();
}
const press = (fn, name = 'click') => () => { sound()?.unlock(); sfx(name); fn(); render(); };
$('language').onchange = () => { lang = $('language').value === 'ko' ? 'ko' : 'en'; try { localStorage.setItem('dispatch-rush:language', lang); } catch {} changeLang(); };
$('play').onclick = press(() => { if (timer === null && s.phase === 'playing') loop(); else stop(); });
$('clock-step').onclick = press(() => { stop(); E.step(s); if (s.phase !== 'playing') stop(); });
$('staff-down').onclick = press(() => { E.setStaff(s, s.staff - 1); actions.push({ kind: 'staff', minute: s.minute, value: s.staff }); }, 'down');
$('staff-up').onclick = press(() => { E.setStaff(s, s.staff + 1); actions.push({ kind: 'staff', minute: s.minute, value: s.staff }); }, 'up');
$('eta-down').onclick = press(() => E.setBuffer(s, s.buffer - 1), 'down');
$('eta-up').onclick = press(() => E.setBuffer(s, s.buffer + 1), 'up');
document.querySelectorAll('[data-upgrade]').forEach(b => b.onclick = press(() => { if (E.buy(s, b.dataset.upgrade)) { sfx('upgrade'); $('play').focus(); } }, 'select'));
$('skip').onclick = press(() => { E.buy(s, 'skip'); $('play').focus(); });
$('retry').onclick = press(() => { stop(); s = firstWave(); actions = []; renderRules(); $('play').focus(); });
$('help').onclick = press(() => { stop(); renderRules(); $('rules').hidden = false; $('rules-close').focus(); });
$('rules-close').onclick = press(() => { $('rules').hidden = true; });
$('mute').onclick = () => { sound()?.unlock(); sound()?.toggle(); render(); };
document.addEventListener('keydown', e => {
  if (e.target.tagName === 'SELECT') return;
  if (e.key === ' ' && s.phase === 'playing') { e.preventDefault(); $('play').click(); }
});
window.addEventListener('pointerdown', () => sound()?.unlock(), { once: true });
changeLang();
window.__rush = { get state() { return s; } };
})();
