// Dispatch Rush UI: renders the sim, runs the clock, plays feedback.
(() => {
'use strict';
const E = window.DispatchRush, sound = () => window.RushAudio;
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const fixedSeed = params.has('seed') ? Number(params.get('seed')) : null;
const newSeed = () => fixedSeed ?? (1 + Math.floor(Math.random() * 99999));
let lang = 'en';
try { if (localStorage.getItem('dispatch-rush:language') === 'ko') lang = 'ko'; } catch {}
const clock_minute = 1200;
let s = E.newGame(newSeed(), 2), timer = null, lastPhase = 'playing';
let ready = true, speed = 1;
const seen = new WeakSet();

// ---------- copy (kept short on purpose) ----------
const COPY = {
  en: {
    waves: ['Lunch', 'Evening rush', 'Winter rain'],
    twist: { calm: 'Calm', kitchen: 'Kitchen jam', traffic: 'Traffic', storm: 'Road closures' },
    twistSub: { calm: 'warm-up', kitchen: '+2 min prep', traffic: '+2 min travel', storm: '0–4 min closures' },
    start: 'Start shift', resume: 'Resume', pause: 'Pause', next: 'Next', skip: 'Skip',
    startGoal: 'Deliver on time. Watch the bags at the shop. Will a rider return before they pile up?',
    riders: 'Riders', settings: 'Shift settings',
    clear: n => 'Wave ' + n + ' clear', hint: { prep: 'Kitchen backed up', riders: 'Not enough riders', promise: 'Promises too tight' },
    up: { infra: 'Depot', fleet: 'Rider pool', science: 'Data' },
    upSub: { infra: '+1 prep lane', fleet: 'cap +2 · wage −20%', science: 'sees closures & riders' },
    won: 'Contract met!', lost: 'Contract missed', retry: 'Replay this city', rulesTitle: 'How to play', close: 'Got it',
    rules: [
      ['check', 'On time = arrive 3 min before to 1 min after the promise.'],
      ['cross', 'Late = after that, or never delivered.'],
      ['coin', 'Early is not on time, and long promises pay less.'],
      ['rider', 'Call one rider at a time. Wages start on arrival and continue between pickups.'],
      ['road', 'Select a house to give it the next pickup.'],
      ['clock', 'Promise changes in Shift settings apply to new orders.'],
      ['data', 'Goal after 3 waves: ✓ ≥70%, ✗ ≤20%, cash ≥0.'],
    ],
    seed: n => 'Run seed ' + n, surge: 'Rush!', shortfall: 'Low cash: rider sent home',
    joining: 'Joining', early: 'early', minute: 'min',
  },
  ko: {
    waves: ['점심', '퇴근길 피크', '겨울비'],
    twist: { calm: '평온', kitchen: '주방 정체', traffic: '교통 체증', storm: '도로 통제' },
    twistSub: { calm: '몸풀기', kitchen: '조리 +2분', traffic: '이동 +2분', storm: '통제 0–4분' },
    start: '배달 시작', resume: '계속', pause: '일시정지', next: '다음', skip: '건너뛰기',
    startGoal: '약속 시간에 배달하세요. 가게에 봉투가 쌓이기 전에 라이더가 돌아올까요?',
    riders: '라이더', settings: '운영 조정',
    clear: n => '웨이브 ' + n + ' 완료', hint: { prep: '주방이 밀렸어요', riders: '라이더가 부족해요', promise: '약속이 빡빡해요' },
    up: { infra: '보급소', fleet: '라이더 풀', science: '예측 데이터' },
    upSub: { infra: '조리 라인 +1', fleet: '한도 +2 · 임금 −20%', science: '통제·라이더 반영' },
    won: '계약 달성!', lost: '계약 미달', retry: '같은 동네 다시 운영', rulesTitle: '플레이 방법', close: '알겠어요',
    rules: [
      ['check', '정시 = 약속 3분 전 ~ 1분 후 도착.'],
      ['cross', '지각 = 그보다 늦거나 미배송.'],
      ['coin', '이른 도착은 정시가 아니고, 긴 약속은 운임이 줄어요.'],
      ['rider', '한 번에 한 명씩 호출해요. 합류하면 주문을 기다리는 동안에도 임금이 나가요.'],
      ['road', '집을 선택하면 그곳으로 갈 주문을 먼저 픽업해요.'],
      ['clock', '운영 조정에서 바꾼 약속 시간은 새 주문부터 적용돼요.'],
      ['data', '3웨이브 후 목표: ✓ 70% 이상, ✗ 20% 이하, 잔액 0 이상.'],
    ],
    seed: n => '런 시드 ' + n, surge: '주문 폭주!', shortfall: '잔액 부족: 라이더 귀가',
    joining: '합류 중', early: '이른', minute: '분',
  },
};
const T = () => COPY[lang];
let previous = null;
const local = (en, ko) => lang === 'ko' ? ko : en;

// ---------- pixel icons (8x8 bitmaps, drawn in currentColor) ----------
const ICONS = {
  check: ['........', '......##', '.....##.', '#...##..', '##.##...', '.###....', '..#.....', '........'],
  cross: ['##....##', '.##..##.', '..####..', '...##...', '..####..', '.##..##.', '##....##', '........'],
  coin: ['..####..', '.#....#.', '#..##..#', '#.##...#', '#...##.#', '#..##..#', '.#....#.', '..####..'],
  rider: ['...##...', '..####..', '...##...', '.######.', '...##...', '..####..', '.#....#.', '#.#..#.#'],
  clock: ['..####..', '.#..#.#.', '#...#..#', '#...###.', '#......#', '.#....#.', '..####..', '........'],
  play: ['.#......', '.###....', '.#####..', '.#######', '.#######', '.#####..', '.###....', '.#......'],
  pause: ['.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.'],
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

const routes = [[0, 1], [0, 4, 2], [0, 4, 5, 3]];
function routePosition(region, progress) {
  const nodes = routes[region].map(i => coords[i]);
  const lengths = nodes.slice(1).map(([x,y], i) => Math.hypot(x-nodes[i][0], y-nodes[i][1]));
  let left = Math.min(1, progress) * lengths.reduce((a,b) => a+b, 0);
  for (let i=0; i<lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length-1) {
      const [x,y] = nodes[i], dx = nodes[i+1][0]-x, dy = nodes[i+1][1]-y;
      return [x+dx*left/lengths[i], y+dy*left/lengths[i], Math.atan2(dy,dx)*180/Math.PI];
    }
    left -= lengths[i];
  }
}

// ---------- map ----------
function paintMap() {
  const svg = sv('svg', { viewBox: '0 0 660 388', role: 'img', 'aria-label': local('Delivery district', '배달 동네') });
  svg.innerHTML = window.ModelTown.layout(coords, roads);
  const routeColors = ['#19776e', '#92551e', '#665a9a'];
  routes.forEach((route, region) => {
    const active = s.riders.some(r => r.job && s.orders.find(o=>o.id===r.job)?.region===region);
    svg.append(sv('polyline',{points:route.map(i=>coords[i].join(',')).join(' '),fill:'none',stroke:routeColors[region],'stroke-width':active?4:2,'stroke-dasharray':active?'8 4':'2 7',opacity:active?.9:.45}));
  });
  if (E.profiles[s.wave].weather) {
    const r = sv('g', { opacity: '.3', 'aria-hidden': 'true' });
    for (let i = 0; i < 40; i++) { const x = (i * 67 + s.minute * 19) % 660, y = (i * 43 + s.minute * 11) % 388; r.append(sv('path', { d: 'M' + x + ' ' + y + 'l-4 9', stroke: '#b5e4f2', 'stroke-width': 1 })); }
    svg.append(r);
  }
  const ready = s.orders.filter(o => o.wave === s.wave && o.outcome === null && o.rider === null && o.ready <= s.minute);
  // Mark a bag when even an immediate pickup risks missing its promise.
  const atRisk = o => s.minute + o.distance + 1 > o.promise + 1;
  if (ready.length) {
    const caption = sv('text', { x: 135, y: 189, class: 'map-caption', 'text-anchor': 'middle' });
    caption.textContent = local('Ready', '픽업 대기') + ' ×' + ready.length;
    caption.classList.toggle('at-risk', ready.some(atRisk));
    svg.append(caption);
  }
  for (let i=0; i<Math.min(ready.length,10); i++) {
    const x=98+(i%5)*16, y=141+Math.floor(i/5)*17;
    svg.append(sv('path',{class:'ready-bag',d:`M${x} ${y}h13v13h-13z m3 0v-4h7v4`,fill:atRisk(ready[i]) ? '#ff887d' : '#ffd285',stroke:'#34261e','stroke-width':2}));
  }
  function address(x, y, region, inUse) {
    const marker = sv('g', {transform: `translate(${x} ${y})`});
    const color = inUse ? routeColors[region] : '#596d66';
    marker.append(sv('circle', {r: 12, fill: color, stroke: '#fffaf0', 'stroke-width': 2}));
    const number = sv('text', {class:'address-number', 'text-anchor':'middle', y:6});
    number.textContent = region + 1;
    marker.append(number);
    svg.append(marker);
    return marker;
  }
  for (let region=0; region<3; region++) {
    const [x,y] = coords[region+1];
    const active = s.orders.some(o=>o.wave===s.wave && o.region===region && o.rider && !o.outcome);
    address(x+17, y-28, region, active).dataset.destination = region + 1;
  }
  s.riders.filter(r => !r.benched || r.job).forEach((r, i) => {
    let [x, y] = coords[0];
    const order = s.orders.find(o => o.id === r.job);
    if (order) {
      let angle;
      [x,y,angle] = routePosition(order.region,(s.minute-order.dispatchedAt)/(r.openAt-order.dispatchedAt));
      svg.append(sv('path',{d:'M5 0h19l-7 -6m7 6l-7 6', transform:`translate(${x} ${y}) rotate(${angle})`, fill:'none',stroke:routeColors[order.region],'stroke-width':4}));
    }
    else { x += i % 2 ? 29 : -29; y += i * 14 - 40; }
    const bike=sv('g',{transform:`translate(${x} ${y})`,opacity:!r.job&&r.openAt>s.minute?.48:1});
    bike.innerHTML='<ellipse cy="4" rx="11" ry="3" fill="#78928b"/><g stroke="#273d42" stroke-width="2"><circle cx="-6" cy="1" r="3" fill="#fff"/><circle cx="7" cy="1" r="3" fill="#fff"/><path d="M-6 0h8l3 -6h3" fill="none"/></g><rect x="-10" y="-8" width="7" height="6" rx="1" fill="#d97842"/><path d="M-2 -2v-8l5 3" fill="none" stroke="#225e64" stroke-width="4"/><circle cx="0" cy="-13" r="3" fill="#efbc92"/><path d="M-4 -14q1 -7 7 -2l1 2z" fill="#234f54"/>';
    svg.append(bike);
    if (order) address(x-12, y-23, order.region, true);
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

// Handle sim events we have not seen yet: popups, sounds, toasts.
function feedback() {
  const fresh = s.events.filter(e => !seen.has(e)).reverse();
  for (const e of fresh) {
    seen.add(e);
    if (e.type === 'result') { popup(e); sfx(e.outcome === 'ontime' ? 'ontime' : e.outcome === 'early' ? 'early' : e.outcome === 'undelivered' ? 'miss' : 'late'); }
    else if (e.type === 'surge') { toast(T().surge, 'warn'); sfx('surge'); }
    else if (e.type === 'shortfall') { toast(T().shortfall, 'warn'); sfx('miss'); }
    else if (e.type === 'waveEnd') sfx(s.phase === 'finished' ? (s.won ? 'win' : 'lose') : 'clear');
  }
}

// ---------- wave-end and results ----------
function statBlock(stats, wages, cash) {
  function stat(label, value, color = '') {
    return `<div class="stat ${color}"><small>${label}</small><b>${value}</b></div>`;
  }
  return stat(local('On time', '정시') + ' ' + stats.ontime + '/' + stats.orders, pct(stats.rateOn), stats.rateOn >= E.contracts.onTime ? 'good' : 'bad') +
    stat(local('Late', '지각'), pct(stats.rateLate), stats.rateLate <= E.contracts.late ? 'good' : 'bad') +
    stat(local('Rider wages', '라이더 임금'), '¤' + wages.toFixed(2)) +
    stat(local('Cash left', '남은 잔액'), '¤' + cash.toFixed(2), cash < 0 ? 'bad' : 'coin');
}
function renderUpgrade() {
  const t = T(), w = s.waveStats[s.wave];
  $('up-title').textContent = t.clear(s.wave + 1);
  $('up-stats').innerHTML = statBlock(w, w.wages, s.cash);
  const top = Object.entries(w.causes).sort((a, b) => b[1] - a[1])[0];
  const nextTwist = twistOf(s.wave + 1);
  const hint = $('up-hint');
  hint.textContent = [top[1] && t.hint[top[0]], investmentLine(w), priorityReceipt(w.wave)].filter(Boolean).join(' · ');
  hint.hidden = !hint.textContent;
  $('up-next').innerHTML = `<span>${t.next}</span>${icon(nextTwist)}<b>${t.twist[nextTwist]}</b><small>${t.twistSub[nextTwist]}</small>`;
  document.querySelectorAll('[data-upgrade]').forEach(b => {
    const key = b.dataset.upgrade, cost = E.upgrades[key].cost, pv = E.previewUpgrade(s, key);
    b.querySelector('strong').textContent = t.up[key];
    const delta = pv ? Math.round((pv.rateOn - w.rateOn) * 100) : 0;
    const improved = {fleet:local('cap +2 · half wages','한도 +2 · 임금 절반'), infra:local('+1 lane · prep −1 min','라인 +1 · 조리 −1분'), science:local('sees kitchen queue','주방 대기 반영')};
    b.querySelector('.pred').innerHTML = `<small>${s.levels[key] ? improved[key] : t.upSub[key]}</small><span class="delta ${delta > 0 ? 'good' : ''}">${local('Last rush','지난 러시')} ${pct(w.rateOn)} → ${pct(pv?.rateOn)}</span>`;
    b.querySelector('em').innerHTML = icon('coin') + cost;
    b.disabled = s.cash < cost;

  });
  $('skip').textContent = t.skip;
}
function investmentLine(w) {
  const key = s.investments[w.wave];
  if (!key || key === 'skip') return '';
  const label = {infra: local('kitchen wait','조리 대기'), fleet: local('wages','임금'), science: local('promise error','약속 오차')};
  const value = {infra:w.prepWait, fleet:w.wages, science:w.meanPromiseError};
  return T().up[key] + ' · ' + label[key] + ' ' + value[key] + (key === 'fleet' ? ' ¤' : T().minute);
}
function outcome(o) {
  const labels = { ontime: local('on time', '정시'), late: local('late', '지각'),
    early: T().early, undelivered: local('unserved', '미배송') };
  return labels[o.failed ? 'undelivered' : o.outcome];
}
function priorityPickup(o) {
  return local('Priority pickup ', '우선 픽업 ') + o.dispatchedAt + T().minute;
}
function priorityReceipt(wave) {
  const order = s.orders.reduce((latest, o) => o.wave === wave && o.prioritized &&
    (!latest || o.dispatchedAt >= latest.dispatchedAt) ? o : latest, null);
  return order ? [priorityPickup(order), order.id, outcome(order)].join(' · ') : '';
}
function receipt(w) {
  const orders = s.orders.filter(o => o.wave === w.wave);
  // Pick a ticket whose outcome changed on replay, or the longest rider wait.
  const wait = o => Math.max(0,(o.dispatchedAt ?? o.resolvedAt) - o.ready);
  const before = o => previous?.orders.find(old => old.id === o.id);
  const changed = orders.find(o => before(o) && before(o).outcome !== o.outcome);
  const o = changed || orders.find(o => o.calledAt != null) || orders.reduce((a,b) => wait(b)>wait(a) ? b : a);
  const action = o.prioritized ? priorityPickup(o) : o.calledAt != null
    ? local('Called at ', '호출 ') + o.calledAt + T().minute + ' → ' + o.rider + ' ' + local('pickup ', '픽업 ') + o.dispatchedAt + T().minute
    : o.buffer ? local('New promise ', '새 약속 ') + signed(o.buffer) + T().minute
    : local('Promised ', '약속 ') + o.promise + T().minute;
  const old = before(o);
  return [action, o.id + ' · ' + local('wait ','대기 ') + wait(o) + T().minute,
    (old && (old.outcome !== o.outcome || old.payout !== o.payout) ? local('Last run ','지난 판 ') + outcome(old) + ' ¤' + old.payout + ' → ' : '') + outcome(o) + ' ¤' + o.payout,
    o.prioritized ? '' : priorityReceipt(w.wave)].filter(Boolean).join(' · ');
}
function renderResults() {
  const t = T(), a = E.metrics(s, true);
  $('result-title').textContent = s.won ? t.won : t.lost;
  $('result-title').className = s.won ? 'good' : 'bad';
  $('result-stats').innerHTML = statBlock(a, s.waveStats.reduce((total, w) => total + w.wages, 0), s.cash);
  $('result-story').replaceChildren(...s.waveStats.map(w => { const p=document.createElement('p'); p.textContent=receipt(w); return p; }));
  if (previous) {
    const last = E.metrics(previous, true);
    const comparison = document.createElement('p');
    comparison.textContent = local('Last run → this run', '지난 판 → 이번 판') + ' · '
      + local('On time ', '정시율 ') + pct(last.rateOn) + ' → ' + pct(a.rateOn) + ' · '
      + local('Cash ', '잔액 ') + previous.cash.toFixed(2) + ' → ' + s.cash.toFixed(2);
    $('result-story').prepend(comparison);
  }
  $('retry').textContent = t.retry;
}

function hiringTerms() {
  const {pending, delay, rate} = E.recruitment(s);
  const cap = E.cap(s), capped = s.staff >= cap;
  const wage = '¤' + rate.toFixed(2);
  const roster = s.staff + '/' + cap;
  const payroll = '¤' + (E.paidRiders(s) * rate).toFixed(2);
  let title = local('Call 1 rider', '1명 호출');
  let terms;
  if (pending) {
    title = T().joining;
    const remaining = pending.openAt - s.minute;
    terms = local(`1 rider in ${remaining} min · +${wage}/min`, `1명 ${remaining}분 후 합류 · +${wage}/분`);
  } else if (capped) {
    title = local('Roster full', '라이더 한도 도달');
    terms = local('All slots filled', '모든 자리 배정됨');
  } else if (s.riders[s.staff]?.job != null) {
    terms = local(`Already paid · ${wage}/min after delivery`, `이미 지급 중 · 배달 후에도 분당 ${wage}`);
  } else if (!delay) {
    terms = local(`Joins now · +${wage}/min`, `즉시 합류 · +${wage}/분`);
  } else {
    terms = local(`Joins in ${delay} min · +${wage}/min`, `${delay}분 후 합류 · +${wage}/분`);
  }
  return {label: title + ' · ' + roster, terms, payroll: local(`Now ${payroll}/min`, `현재 ${payroll}/분`), blocked: Boolean(pending) || capped, pending};
}

// ---------- main render ----------
function render() {
  const t = T(), p = E.profiles[s.wave], live = s.phase === 'playing';
  const running = timer !== null, help_open = !$('rules').hidden;
  $('wave-dots').innerHTML = [0, 1, 2].map(i => `<span class="${i < s.wave || (i === s.wave && s.phase !== 'playing') ? 'done' : i === s.wave ? 'now' : ''}"></span>`).join('');
  $('wave-title').textContent = t.waves[s.wave];
  const tw = twistOf(s.wave);
  const twist = $('twist');
  twist.hidden = tw !== 'traffic' && tw !== 'storm';
  twist.innerHTML = twist.hidden ? '' : `${icon(tw)}<b>${t.twist[tw]}</b><small>${t.twistSub[tw]}</small>`;
  $('cash').textContent = Math.floor(s.cash);
  $('cash').parentElement.classList.toggle('bad', s.cash < 0);
  const left = Math.max(0, 1 - s.minute / p.minutes);
  $('timer-fill').style.width = (left * 100) + '%';
  $('timer-fill').parentElement.classList.toggle('grace', s.minute > p.minutes && live);
  $('shift').textContent = s.minute + local(' min','분');
  // Optional staffing and new-order promise controls.
  const hiring = hiringTerms();
  $('staff-joining').textContent = (hiring.pending ? t.joining + ' · ' : '') + hiring.terms;
  const ticket = s.orders.findLast(o => o.wave === s.wave);
  const science = s.investments[s.wave] === 'science';
  $('ticket').hidden = !ticket || !(ticket.buffer || s.buffer || science);
  $('ticket').textContent = $('ticket').hidden ? '' :
    local('Last order ', '최근 주문 ') + ticket.id + ' · ' + local('Promised ', '약속 시간 ') + ticket.eta + local(' min', '분') +
    (science ? ' · ' + local('Closure +', '통제 +') + ticket.closure + local(' min', '분') : '');
  $('staff-label').textContent = t.riders;
  $('promise-label').textContent = local('New promises','새 약속');
  $('staff').textContent = s.staff + '/' + E.cap(s);
  $('buffer').textContent = signed(s.buffer) + t.minute;
  $('payroll').textContent = hiring.payroll;
  $('buffer-cost').textContent = local('New orders only','새 주문부터');
  for (const id of ['play', 'clock-step', 'speed-normal', 'speed-fast']) $(id).disabled = !live || help_open;
  $('staff-down').disabled = !live || s.staff <= 1; $('staff-up').disabled = !live || hiring.blocked;
  $('eta-down').disabled = !live || s.buffer <= -3; $('eta-up').disabled = !live || s.buffer >= 3;
  $('start-screen').hidden = !ready || !live;
  $('start-goal').textContent = t.startGoal;
  $('start-label').textContent = t.start;
  const play_label = running ? t.pause : ready ? t.start : t.resume;
  const play = $('play');
  play.title = play_label;
  play.setAttribute('aria-label', play_label);
  play.querySelector('i').dataset.icon = running ? 'pause' : 'play';
  play.classList.toggle('running', running);
  $('hud').classList.toggle('running', running);
  $('hud').style.setProperty('--minute-duration', clock_minute / speed + 'ms');
  $('speed-normal').setAttribute('aria-pressed', speed === 1);
  $('speed-fast').setAttribute('aria-pressed', speed === 2);
  paintMap();
  feedback();
  const muted = Boolean(sound()?.muted);
  $('mute').querySelector('i').dataset.icon = muted ? 'muted' : 'sound';
  $('mute').setAttribute('aria-pressed', muted);
  paintIcons();
  $('upgrade').hidden = s.phase !== 'upgrade';
  $('results').hidden = s.phase !== 'finished';
  $('app').inert = !live || help_open;
  ops?.render(s, lang, live && !help_open && !ready, hiring);
  if (s.phase === 'upgrade') renderUpgrade();
  if (s.phase === 'finished') renderResults();
  if (lastPhase !== s.phase) {
    $('shift-settings').open = false;
    if (live) $(ready ? 'start-game' : 'play').focus({ preventScroll: true });
    else document.querySelector((s.phase === 'upgrade' ? '#upgrade' : '#results') + ' button:not(:disabled)')?.focus({ preventScroll: true });
  }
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
function loop() { stop(); timer = setInterval(() => { advance(); render(); }, clock_minute / speed); }
function stop() { if (timer !== null) clearInterval(timer); timer = null; }
function advance() {
  E.step(s);
  if (s.phase === 'playing') ops?.afterStep(s, timer !== null, stop);
  else stop();
}
function setSpeed(next) {
  if (speed === next) return;
  speed = next;
  if (timer !== null) loop();
}

function changeLang() {
  document.documentElement.lang = lang;
  $('language').value = lang;
  for (const [id, en, ko] of [['staff-down', 'Fewer riders', '라이더 줄이기'], ['staff-up', 'More riders', '라이더 늘리기'], ['eta-down', 'Shorter promises', '약속 줄이기'], ['eta-up', 'Longer promises', '약속 늘리기'], ['mute', 'Mute audio', '음소거'], ['language', 'Language', '언어'], ['clock-controls', 'Game clock', '게임 시간'], ['clock-step', 'Step one minute', '1분 진행']])
    $(id).setAttribute('aria-label', lang === 'ko' ? ko : en);
  $('clock-step').textContent = local('+1 min', '+1분');
  $('settings-toggle').textContent = T().settings;
  $('help').textContent = T().rulesTitle;
  renderRules(); render();
}
const press = (fn, name = 'click') => () => { sound()?.unlock(); sfx(name); fn(); render(); };
$('language').onchange = () => { lang = $('language').value === 'ko' ? 'ko' : 'en'; try { localStorage.setItem('dispatch-rush:language', lang); } catch {} changeLang(); };
$('play').onclick = press(() => {
  if (timer !== null) {
    stop();
    return;
  }
  ready = false;
  ops?.keep();
  loop();
});
$('start-game').onclick = () => { $('play').click(); $('play').focus({ preventScroll: true }); };
$('speed-normal').onclick = press(() => setSpeed(1));
$('speed-fast').onclick = press(() => setSpeed(2));
$('clock-step').onclick = press(() => { ready = false; stop(); ops?.keep(); advance(); });
function adjust(kind, delta) {
  const setter = kind === 'staff' ? E.setStaff : E.setBuffer;
  setter(s, s[kind] + delta);
}
for (const [id,kind,delta] of [['staff-down','staff',-1],['staff-up','staff',1],['eta-down','buffer',-1],['eta-up','buffer',1]]) {
  $(id).onclick = press(() => adjust(kind,delta),delta>0?'up':'down');
}
document.querySelectorAll('[data-upgrade]').forEach(b => b.onclick = press(() => { if (E.buy(s, b.dataset.upgrade)) sfx('upgrade'); }, 'select'));
$('skip').onclick = press(() => { E.buy(s, 'skip'); });
$('retry').onclick = press(() => { stop(); previous = s; s = E.newGame(s.seed, 2); ready = true; speed = 1; $('fx').replaceChildren(); renderRules(); });
$('help').onclick = press(() => { stop(); ops?.suspendResume(); renderRules(); $('rules').hidden = false; $('rules-close').focus(); });
$('rules-close').onclick = () => {
  press(() => { $('rules').hidden = true; })();
  $('help').focus({ preventScroll: true });
};
$('mute').onclick = () => { sound()?.unlock(); sound()?.toggle(); render(); };
document.addEventListener('keydown', e => {
  if (!$('rules').hidden && e.key === 'Escape') { e.preventDefault(); $('rules-close').click(); }
  if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('button, input, select, textarea, a, summary, [contenteditable]')) return;
  if (e.key === ' ' && !$('play').disabled) { e.preventDefault(); $('play').click(); }
});
window.addEventListener('pointerdown', () => sound()?.unlock(), { once: true });
const ops = window.RushOpsChoice?.mount({ E, map: $('map'), resume: loop, refresh: render, playSound: sfx });
changeLang();
window.__rush = { get state() { return s; } };
})();
