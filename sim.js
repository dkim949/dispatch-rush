// Dispatch Rush deterministic engine. One step() = one simulated minute.
// No DOM access: shared by the browser game (rush.js), unit tests and tools/.
(function (root) {
'use strict';

const contracts = { onTime: 0.70, late: 0.20 };

// Wave profiles. interval: minutes between regular orders; surge window adds
// extra orders. traffic/weather: extra travel minutes the base forecast does
// not know about (weather also adds route noise). wage: per paid rider-minute.
const profiles = [
  { id: 'lunch',  minutes: 22, weather: 0, traffic: 0, interval: 3, surge: 9, extra: 2, wage: .55, callup: 2 },
  { id: 'rush',   minutes: 24, weather: 0, traffic: 0, interval: 2, surge: 8, extra: 1, wage: .62, callup: 2 },
  { id: 'winter', minutes: 26, weather: 1, traffic: 0, interval: 2, surge: 8, extra: 2, wage: .72, callup: 3 },
];

// Each upgrade answers one bottleneck:
//  fleet   -> rider shortage  (roster cap +2, call-up 1 min faster, wages -20%)
//  infra   -> prep backlog    (one more prep lane; level 2 also 1 min faster prep)
//  science -> bad promises    (forecast reads closures and rider queue; level 2 the kitchen)
const upgrades = {
  fleet:   { cost: 36, key: 'fleet' },
  infra:   { cost: 40, key: 'infra' },
  science: { cost: 32, key: 'science' },
};

// MAX_PROMISE: customers will not accept a longer promise, so an accurate
// forecast cannot hide a backlog forever.
const BASE_CAP = 5, BASE_LANES = 2, GRACE = 12, MAX_PROMISE = 15;
const clamp = (x, min, max) => Math.max(min, Math.min(x, max));
const round2 = x => Math.round(x * 100) / 100;
const left = o => o.outcome === null;

// Each seed gives waves 2 and 3 one twist, announced before the wave, so the
// right upgrade depends on the run:
//  kitchen -> +1 prep minute per order (Depot answers it)
//  traffic -> +2 travel minutes, riders tied up longer (Rider pool answers it)
//  storm   -> random road closures (0-3 min) the base forecast cannot see,
//             but the Data model reads (Data answers it)
const modifiers = { calm: {}, kitchen: { prep: 2 }, traffic: { traffic: 2 }, storm: { closures: 1 } };
const twists = ['kitchen', 'traffic', 'storm'];
function modifierFor(seed, w) {
  if (w === 0) return 'calm';
  let x = (seed * 2654435761 + 12345) >>> 0;
  for (let i = 0; i < w + 3; i++) x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
  return twists[(x >>> 16) % twists.length];
}

// Deterministic demand for (seed, wave).
function season(seed, w) {
  let x = (seed + Math.imul(w + 1, 104729)) >>> 0;
  const rnd = n => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return (x >>> 12) % n; };
  const p = profiles[w], mod = modifiers[modifierFor(seed, w)] || {}, out = [];
  for (let t = 0; t < p.minutes; t += p.interval) {
    out.push(t);
    if (t >= p.surge && t < p.surge + p.extra * 2 && t % 2 === 0) out.push(t);
  }
  return out.sort((a, b) => a - b).map((t, i) => ({
    id: 'W' + (w + 1) + '-' + String(i + 1).padStart(2, '0'), t,
    region: rnd(3), prep: 2 + rnd(3) + (mod.prep || 0), distance: 3 + rnd(4),
    // Hidden route noise; winter is noisier.
    variation: rnd(3) - 1 + (p.weather ? rnd(2) : 0),
    closure: mod.closures ? rnd(5) : 0,
  }));
}

function newGame(seed = 42, startingStaff = 3) {
  const s = {
    seed, wave: 0, phase: 'playing', minute: 0, cash: 30, staff: startingStaff, buffer: 0,
    levels: { fleet: 0, infra: 0, science: 0 }, riders: [], orders: [], lanes: [],
    events: [], log: [], waveStats: [], investments: [], spend: [0, 0, 0],
  };
  startWave(s);
  return s;
}

const cap = s => BASE_CAP + 2 * s.levels.fleet;
const callup = s => Math.max(1, profiles[s.wave].callup - s.levels.fleet);
const wageRate = s => profiles[s.wave].wage * [1, .8, .5][s.levels.fleet];
const laneCount = s => BASE_LANES + s.levels.infra;
const serviceTime = (s, prep) => Math.max(1, prep - (s.levels.infra > 1 ? 1 : 0));
const extraTravel = s => profiles[s.wave].weather + profiles[s.wave].traffic + (modifiers[modifierFor(s.seed, s.wave)].traffic || 0);
const baseTravel = (s, o) => o.distance + 1 + extraTravel(s);
const estimateTravel = (s, o) => baseTravel(s, o) + (s.levels.science ? o.closure : 0);
const travelTime = (s, o) => Math.max(2, baseTravel(s, o) + o.closure + o.variation);

function startWave(s) {
  s.phase = 'playing'; s.minute = 0; s.plan = season(s.seed, s.wave);
  s.priority = null;
  s.lanes = Array.from({ length: laneCount(s) }, () => 0);
  s.riders = Array.from({ length: s.staff }, (_, i) => ({ id: 'C' + (i + 1), openAt: 0, job: null, benched: false }));
  s.wages = 0; s.fares = 0; s.log = [];
  // Snapshot used by previewUpgrade() to replay this wave counterfactually.
  s.snapshot = null; s.snapshot = JSON.parse(JSON.stringify(s));
  emission(s, 'wave');
}

function recruitment(s) {
  const pending = s.riders.find(r => !r.benched && r.job === null && r.openAt > s.minute) ?? null;
  const next = s.riders[s.staff];
  const remaining = Math.max(0, (next?.openAt ?? s.minute) - s.minute);
  const returning = next?.job != null || next?.benchedAt === s.minute;
  return { pending, delay: returning ? remaining : Math.max(remaining, callup(s)), rate: wageRate(s) };
}

function setStaff(s, n) {
  if (s.phase !== 'playing' || !Number.isFinite(n)) return false;
  n = clamp(Math.round(n), 1, Math.min(cap(s), s.staff + 1));
  if (n > s.staff) {
    const { pending, delay } = recruitment(s);
    if (pending) return false;
    const r = s.riders[s.staff];
    if (r) {
      r.benched = false;
      if (r.job === null && r.benchedAt !== s.minute) {
        r.calledAt = s.minute;
        r.openAt = s.minute + delay;
      }
    } else {
      s.riders.push({ id: 'C' + n, openAt: s.minute + delay, calledAt: s.minute, job: null, benched: false });
    }
  }
  for (let i = n; i < s.staff; i++) { s.riders[i].benched = true; s.riders[i].benchedAt = s.minute; }
  s.staff = n;
  return true;
}

function setBuffer(s, n) {
  if (s.phase !== 'playing' || !Number.isFinite(n)) return false;
  s.buffer = clamp(Math.round(n), -3, 3);
  return true;
}

const readyForPickup = (s, o) => o.wave === s.wave && left(o) && o.rider === null && o.ready <= s.minute;

function prioritize(s, id) {
  if (s.phase !== 'playing') return false;
  if (id !== null && !s.orders.some(o => o.id === id && readyForPickup(s, o))) return false;
  s.priority = id;
  return true;
}

function ordersFor(s, all) { return all ? s.orders : s.orders.filter(o => o.wave === s.wave); }

function metrics(s, all = false) {
  const list = ordersFor(s, all), done = list.filter(o => !left(o)), t = done.length;
  const count = k => done.filter(o => o.outcome === k).length;
  const ontime = count('ontime'), late = count('late'), early = count('early'), undelivered = count('undelivered');
  return {
    orders: list.length, settled: t, open: list.length - t, ontime, late, early, undelivered,
    rateOn: t ? ontime / t : null, rateLate: t ? late / t : null, rateEarly: t ? early / t : null,
  };
}

function emission(s, type, x = {}) {
  s.events.unshift({ type, wave: s.wave, minute: s.minute, ...x });
  if (s.events.length > 40) s.events.pop();
}

// Riders that will be free (or joining) and not benched.
const activeRiders = s => s.riders.filter(r => !r.benched);

// Forecast minutes from now to arrival. Level 0 knows prep time, route length,
// announced traffic/weather and a rough order count, but not the kitchen line,
// the rider queue or road closures. Level 1 (Data) reads closures and the
// rider queue; level 2 also reads the kitchen line.
function forecast(s, order, queued, service) {
  const lvl = s.levels.science;
  const open = s.orders.filter(o => o.wave === s.wave && left(o) && o.rider === null).length;
  const riders = Math.max(1, activeRiders(s).length);
  const travel = estimateTravel(s, order);
  if (!lvl) return service + travel + Math.max(0, Math.ceil((open - riders) / riders)) * 2;
  const ready = s.minute + queued + service;
  // Rider wait: the k-th soonest free rider, where k = orders already waiting.
  const freeAt = activeRiders(s).map(r => Math.max(r.openAt, s.minute)).sort((a, b) => a - b);
  const riderWait = Math.max(0, (freeAt[Math.min(open, freeAt.length - 1)] ?? ready) - ready);
  return (lvl > 1 ? queued : 0) + service + riderWait + travel;
}

function accept(s, order) {
  const lane = s.lanes.indexOf(Math.min(...s.lanes));
  const queued = Math.max(0, s.lanes[lane] - s.minute);
  const service = serviceTime(s, order.prep);
  const ready = s.minute + queued + service;
  s.lanes[lane] = ready;
  const raw = Math.round(forecast(s, order, queued, service));
  const eta = clamp(raw + s.buffer, 4, MAX_PROMISE);
  s.orders.push({
    id: order.id, wave: s.wave, region: order.region, at: s.minute, ready, raw, eta, buffer: s.buffer,
    promise: s.minute + eta, distance: order.distance, variation: order.variation, closure: order.closure,
    prepQueue: queued, service, rider: null, dispatchedAt: null, arrivedAt: null,
    failed: false, outcome: null, payout: 0,
  });
}

// Fare: longer routes pay more; promising more than the natural trip time
// (prep + route + 3) costs fare; late and early arrivals cost tips.
function fare(o) {
  const fair = o.service + o.distance + 4;
  const over = Math.max(0, o.eta - fair);
  const tip = o.outcome === 'late' ? -4 : o.outcome === 'early' ? -2 : 0;
  return Math.max(1, round2(4.5 + o.distance - over * 0.8 + tip));
}

function settle(s, o, undelivered = false) {
  const d = s.minute;
  o.resolvedAt = d;
  if (undelivered) {
    o.failed = true;
    // Undelivered orders never count as on time. They count as late only if
    // the promise had already passed at the cut-off.
    o.outcome = d > o.promise + 1 ? 'late' : 'undelivered';
    o.payout = 0;
  } else {
    o.arrivedAt = d;
    o.outcome = d > o.promise + 1 ? 'late' : d < o.promise - 3 ? 'early' : 'ontime';
    o.payout = fare(o);
  }
  s.cash = round2(s.cash + o.payout); s.fares = round2(s.fares + o.payout);
  emission(s, 'result', { id: o.id, outcome: o.outcome, failed: o.failed, payout: o.payout, region: o.region, at: o.at, promise: o.promise, arrived: o.arrivedAt, cause: cause(o) });
}

// Main reason an order missed (late or undelivered), for HUD feedback.
function cause(o) {
  if (o.outcome !== 'late' && o.outcome !== 'undelivered') return null;
  const riderWait = o.dispatchedAt == null ? 99 : o.dispatchedAt - o.ready;
  const prep = o.prepQueue;
  if (riderWait >= 2 && riderWait >= prep) return 'riders';
  if (prep >= 2) return 'prep';
  return 'promise';
}

// Paid riders: on a delivery, or on shift and already joined.
const paidRiders = s => s.riders.filter(r => r.job !== null || (!r.benched && r.openAt <= s.minute)).length;

function step(s) {
  if (s.phase !== 'playing') return s;
  const p = profiles[s.wave];
  s.log.push([s.minute, s.staff, s.buffer, s.priority ?? null]);
  const wage = round2(wageRate(s) * paidRiders(s));
  s.cash = round2(s.cash - wage); s.wages = round2(s.wages + wage);
  if (s.cash < 0 && s.staff > 1) { setStaff(s, s.staff - 1); emission(s, 'shortfall', { staff: s.staff }); }
  for (const c of s.riders) {
    if (c.job !== null && c.openAt <= s.minute) {
      const o = s.orders.find(o => o.id === c.job);
      if (o && left(o)) settle(s, o);
      c.job = null;
      emission(s, 'free', { rider: c.id });
    }
  }
  if (s.minute <= p.minutes) for (const o of s.plan) if (o.t === s.minute) accept(s, o);
  if (s.minute === p.surge) emission(s, 'surge');
  const queue = s.orders.filter(o => readyForPickup(s, o));
  const priority_index = queue.findIndex(o => o.id === s.priority);
  if (priority_index > 0) queue.unshift(...queue.splice(priority_index, 1));
  for (const c of s.riders) {
    if (c.benched || c.job !== null || c.openAt > s.minute || !queue.length) continue;
    const o = queue.shift();
    if (o.id === s.priority) {
      o.prioritized = true;
      s.priority = null;
    }
    o.staffAtPickup = s.staff;
    o.calledAt = c.calledAt ?? null;
    o.rider = c.id; o.dispatchedAt = s.minute;
    c.job = o.id; c.openAt = s.minute + travelTime(s, o);
    o.plannedArrival = c.openAt;
  }
  s.minute++;
  const pending = ordersFor(s, false).filter(left);
  if (s.minute > p.minutes) {
    // Past the grace period, orders not yet out the door are cancelled;
    // riders already en route finish their delivery.
    if (s.minute > p.minutes + GRACE) for (const o of pending) if (o.rider === null) settle(s, o, true);
    if (!ordersFor(s, false).some(left)) endWave(s);
  }
  return s;
}

function waveSummary(s) {
  const list = ordersFor(s, false), m = metrics(s);
  const avg = xs => xs.length ? round2(xs.reduce((a, b) => a + b, 0) / xs.length) : 0;
  const causes = { prep: 0, riders: 0, promise: 0 };
  for (const o of list) { const c = cause(o); if (c) causes[c]++; }
  const delivered = list.filter(o => o.arrivedAt != null);
  return {
    wave: s.wave, ...m, fares: s.fares, wages: s.wages, cash: s.cash, causes,
    prepWait: avg(list.map(o => o.prepQueue)),
    riderWait: avg(list.filter(o => o.dispatchedAt != null).map(o => o.dispatchedAt - o.ready)),
    meanPromiseError: avg(delivered.map(o => Math.abs(o.arrivedAt - o.promise))),
    promiseMiss: avg(delivered.map(o => Math.abs(o.arrivedAt - (o.promise - 1)))),
    buffer: avg(list.map(o => o.buffer)),
  };
}

function endWave(s) {
  const summary = waveSummary(s);
  s.priority = null;
  s.waveStats[s.wave] = summary;
  s.phase = s.wave === profiles.length - 1 ? 'finished' : 'upgrade';
  if (s.phase === 'finished') {
    const m = metrics(s, true);
    s.won = m.rateOn >= contracts.onTime && m.rateLate <= contracts.late && s.cash >= 0;
  } else s.won = null;
  emission(s, 'waveEnd', { summary });
}

function applyUpgrade(s, key) {
  s.levels[key]++;
  if (key === 'fleet') s.staff = Math.min(cap(s), s.staff + 1);
}

function buy(s, key) {
  if (s.phase !== 'upgrade') return false;
  if (key !== 'skip') {
    const u = upgrades[key];
    if (!u || s.cash < u.cost) return false;
    s.cash = round2(s.cash - u.cost); s.spend[s.wave] += u.cost;
    applyUpgrade(s, key);
  }
  s.investments[s.wave + 1] = key;
  s.wave++; startWave(s);
  return true;
}

// Counterfactual: replay the wave that just ended with the same per-minute
// controls, but with `key` already owned. Fleet replays use one extra rider.
// Returns the wave summary so upgrade cards can show a predicted effect.
function previewUpgrade(s, key) {
  if (!s.snapshot || s.phase === 'playing') return null;
  const g = JSON.parse(JSON.stringify(s.snapshot));
  const log = s.log;
  if (key !== 'skip') applyUpgrade(g, key);
  const extra = key === 'fleet' ? 1 : 0;
  g.riders = Array.from({ length: g.staff }, (_, i) => ({ id: 'C' + (i + 1), openAt: 0, job: null, benched: false }));
  g.lanes = Array.from({ length: laneCount(g) }, () => 0);
  g.waveStats = []; g.cash = 1e6;
  for (let i = 0; i < 400 && g.phase === 'playing'; i++) {
    const entry = log[Math.min(i, log.length - 1)];
    if (entry) {
      // Several benched riders still out on deliveries can be restored in the same minute.
      const target = clamp(entry[1] + extra, 1, cap(g));
      do {
        if (!setStaff(g, target)) break;
      } while (g.staff < target);
      setBuffer(g, entry[2]);
      if (!prioritize(g, entry[3] ?? null)) prioritize(g, null);
    }
    step(g);
  }
  return g.waveStats[g.wave];
}

const api = { MAX_PROMISE, modifierFor, modifiers, contracts, profiles, upgrades, newGame, cap, callup, wageRate, recruitment, estimateTravel, setStaff, setBuffer, prioritize, step, buy, metrics, season, previewUpgrade, waveSummary, paidRiders, fare };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.DispatchRush = api;
})(globalThis);
