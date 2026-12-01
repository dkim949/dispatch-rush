#!/usr/bin/env node
// Headless strategy comparison for Dispatch Rush.
// Drives the deterministic engine (sim.js) over a fixed seed set with several
// live-control policies and every upgrade order, then prints per-wave and
// total metrics. Analysis only.
//
//   node tools/compare-strategies.cjs              # tables
//   node tools/compare-strategies.cjs --json       # raw summaries
//   node tools/compare-strategies.cjs --seeds 1-40 # other seed set
//   node tools/compare-strategies.cjs --oracle infra>fleet  # hindsight ceiling (slow)
'use strict';
const path = require('path');
const E = require(path.join(__dirname, '..', 'sim.js'));

const args = process.argv.slice(2);
const flag = k => args.includes(k);
const opt = k => (args.indexOf(k) >= 0 ? args[args.indexOf(k) + 1] : null);
function parseSeeds(spec) {
  if (!spec) return [42, ...Array.from({ length: 29 }, (_, i) => 1000 + i * 7919)]; // 30 seeds
  const [a, b] = spec.split('-').map(Number);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}
const SEEDS = parseSeeds(opt('--seeds'));
const WAVES = E.profiles.length;

// ---------- read-only observation ----------
const isOpen = o => o.outcome === null;
function view(s) {
  const wave = s.orders.filter(o => o.wave === s.wave);
  const open = wave.filter(isOpen);
  const waiting = open.filter(o => o.rider === null);
  const readyWaiting = waiting.filter(o => o.ready <= s.minute);
  const soonReady = waiting.filter(o => o.ready <= s.minute + 2);
  const active = s.riders.filter(r => !r.benched);
  const idle = active.filter(r => r.job === null && r.openAt <= s.minute);
  const joining = active.filter(r => r.job === null && r.openAt > s.minute);
  const freeSoon = active.filter(r => r.openAt <= s.minute + 2);
  const settled = wave.filter(o => o.arrivedAt != null).sort((a, b) => a.arrivedAt - b.arrivedAt);
  return { open, waiting, readyWaiting, soonReady, idle, joining, freeSoon, settled };
}

// ---------- policies: called once per minute before E.step() ----------
const policies = {
  // Never touch anything: 2 riders, buffer 0.
  idle() {},

  // Riders: hire when orders ready in the next 2 minutes outnumber riders
  // free in the next 2 minutes; release a rider when two sit idle with
  // nothing coming. Keeps a small cash reserve.
  riders(s) {
    const v = view(s);
    const reserve = 3 + E.profiles[s.wave].wage * s.staff * 3;
    if (v.soonReady.length > v.freeSoon.length && v.joining.length === 0 && s.staff < E.cap(s) && s.cash > reserve)
      E.setStaff(s, s.staff + 1);
    else if (v.idle.length >= 2 && v.soonReady.length === 0 && s.staff > 1) E.setStaff(s, s.staff - 1);
  },

  // Promise: shift the buffer so that recent (arrival - promise) lands at -1,
  // the centre of the on-time window [-3, +1].
  promise(s) {
    const recent = view(s).settled.slice(-4);
    if (!recent.length) return;
    const mean = recent.reduce((a, o) => a + (o.arrivedAt - o.promise), 0) / recent.length;
    const used = recent.reduce((a, o) => a + o.buffer, 0) / recent.length;
    E.setBuffer(s, Math.round(used + mean + 1));
  },

  both(s) { policies.riders(s); policies.promise(s); },
};

// Adaptive upgrade choice: read the announced twist of the next wave and buy
// the upgrade that answers it (what the wave-end screen hints at).
const answer = { kitchen: 'infra', traffic: 'fleet', storm: 'science' };
function adaptivePick(s) {
  const twist = E.modifierFor(s.seed, s.wave + 1);
  let want = answer[twist];
  // Already own the answer: shore up riders instead (the broadest fix).
  if (s.levels[want] > 0) want = want === 'fleet' ? 'infra' : 'fleet';
  return s.cash >= E.upgrades[want].cost ? want : 'skip';
}

function runGame(seed, policy, ups = ['skip', 'skip']) {
  const s = E.newGame(seed, 2);
  let unaffordable = 0;
  for (let g = 0; g < 2000 && s.phase !== 'finished'; g++) {
    if (s.phase === 'upgrade') {
      let k = ups === 'adaptive' ? adaptivePick(s) : ups[s.wave] || 'skip';
      if (k !== 'skip' && s.cash < E.upgrades[k].cost) { k = 'skip'; unaffordable++; }
      E.buy(s, k); continue;
    }
    policies[policy](s); E.step(s);
  }
  const t = E.metrics(s, true);
  return {
    seed, won: !!s.won, cash: s.cash, onTime: t.rateOn, late: t.rateLate, early: t.rateEarly,
    undelivered: t.undelivered, waves: s.waveStats, spend: s.spend.reduce((a, b) => a + b, 0), unaffordable,
    fails: [t.rateOn < E.contracts.onTime && 'ontime', t.rateLate > E.contracts.late && 'late', s.cash < 0 && 'cash'].filter(Boolean),
  };
}

const pct = x => (x * 100).toFixed(0).padStart(3) + '%';
const num = (x, d = 1) => x.toFixed(d).padStart(6);
function summarize(runs) {
  const mean = f => runs.reduce((a, r) => a + f(r), 0) / runs.length;
  return {
    winRate: mean(r => +r.won), onTime: mean(r => r.onTime), late: mean(r => r.late), early: mean(r => r.early),
    undelivered: mean(r => r.undelivered), cash: mean(r => r.cash), minCash: Math.min(...runs.map(r => r.cash)),
    spend: mean(r => r.spend), unaffordable: mean(r => r.unaffordable),
    fares: mean(r => r.waves.reduce((a, w) => a + w.fares, 0)), wages: mean(r => r.waves.reduce((a, w) => a + w.wages, 0)),
    fail: ['ontime', 'late', 'cash'].map(k => k + ':' + runs.filter(r => r.fails.includes(k)).length).join(' '),
    waves: Array.from({ length: WAVES }, (_, w) => {
      const m = f => mean(r => f(r.waves[w]));
      return { onTime: m(x => x.rateOn), late: m(x => x.rateLate), early: m(x => x.rateEarly), undelivered: m(x => x.undelivered),
        fares: m(x => x.fares), wages: m(x => x.wages), prepWait: m(x => x.prepWait), riderWait: m(x => x.riderWait),
        promiseMiss: m(x => x.promiseMiss), prep: m(x => x.causes.prep), riders: m(x => x.causes.riders), promise: m(x => x.causes.promise) };
    }),
  };
}
function policyTable(title, rows) {
  console.log('\n## ' + title);
  console.log('policy     win  onT late early undel  fares  wages  spend   cash minCash  fails');
  for (const [n, x] of rows) console.log(n.padEnd(9), pct(x.winRate), pct(x.onTime), pct(x.late), pct(x.early), num(x.undelivered),
    num(x.fares), num(x.wages), num(x.spend), num(x.cash), num(x.minCash), ' ', x.fail);
}
function waveTable(title, rows) {
  console.log('\n## ' + title + ' (per wave, mean over seeds)');
  console.log('policy   w  onT late early undel  fares  wages | prepQ riderW promMiss | late causes prep/riders/promise');
  for (const [n, x] of rows) x.waves.forEach((w, i) => console.log(n.padEnd(8), i + 1, pct(w.onTime), pct(w.late), pct(w.early),
    num(w.undelivered), num(w.fares), num(w.wages), '|', num(w.prepWait), num(w.riderWait), num(w.promiseMiss), '|',
    [w.prep, w.riders, w.promise].map(v => v.toFixed(1)).join('/')));
}

const POLICIES = Object.keys(policies);
const KEYS = ['skip', 'fleet', 'infra', 'science'];
const ORDERS = KEYS.flatMap(a => KEYS.map(b => [a, b]));

if (opt('--oracle')) {
  // Hindsight ceiling: best static (staff, buffer) per wave, per seed.
  const ups = opt('--oracle').split('>');
  const STAFF = [1, 2, 3, 4, 5, 6], BUF = [-2, -1, 0, 1, 2, 3];
  const clone = x => JSON.parse(JSON.stringify(x));
  let wins = 0;
  for (const seed of SEEDS) {
    let best = false;
    const rec = s => {
      for (const st of STAFF) for (const b of BUF) {
        if (best || st > E.cap(s)) continue;
        const c = clone(s);
        for (let g = 0; g < 300 && c.phase === 'playing'; g++) { E.setStaff(c, st); E.setBuffer(c, b); E.step(c); }
        if (c.phase === 'finished') { if (c.won) best = true; }
        else { let k = ups[c.wave] || 'skip'; if (k !== 'skip' && c.cash < E.upgrades[k].cost) k = 'skip'; E.buy(c, k); rec(c); }
      }
    };
    rec(E.newGame(seed, 2)); wins += best;
  }
  console.log('Hindsight ceiling ' + ups.join('>') + ': ' + wins + '/' + SEEDS.length + ' seeds winnable with static per-wave settings');
  process.exit(0);
}

if (flag('--by-twist')) {
  // Win rate of each upgrade order split by the run's twists (wave 2 / wave 3).
  const groups = {};
  for (const seed of SEEDS) (groups[E.modifierFor(seed, 1) + '/' + E.modifierFor(seed, 2)] ??= []).push(seed);
  const cols = [...ORDERS.map(o => o.join('>')), 'adaptive'].filter(k => !k.includes('skip') || k === 'skip>skip');
  console.log('twists(n)'.padEnd(22) + cols.map(k => k.replace(/fleet/g, 'F').replace(/infra/g, 'D').replace(/science/g, 'S').replace(/skip/g, '-').padStart(9)).join(''));
  for (const [g, seeds] of Object.entries(groups).sort()) console.log((g + '(' + seeds.length + ')').padEnd(22) + cols.map(k =>
    pct(seeds.filter(seed => runGame(seed, 'both', k === 'adaptive' ? 'adaptive' : k.split('>')).won).length / seeds.length).padStart(9)).join(''));
  process.exit(0);
}

const out = { seeds: SEEDS, none: {}, orders: {} };
for (const p of POLICIES) out.none[p] = summarize(SEEDS.map(s => runGame(s, p)));
for (const p of POLICIES) {
  out.orders[p] = {};
  for (const o of ORDERS) out.orders[p][o.join('>')] = summarize(SEEDS.map(s => runGame(s, p, o)));
  out.orders[p].adaptive = summarize(SEEDS.map(s => runGame(s, p, 'adaptive')));
}
if (flag('--json')) { console.log(JSON.stringify(out, null, 1)); process.exit(0); }

console.log('Seeds (' + SEEDS.length + '): ' + SEEDS.join(','));
policyTable('No upgrades', POLICIES.map(p => [p, out.none[p]]));
waveTable('No upgrades', POLICIES.map(p => [p, out.none[p]]));
const best = Object.entries(out.orders.both).filter(([k]) => k !== 'adaptive').sort((a, b) => b[1].winRate - a[1].winRate)[0][0];
policyTable('Best order for "both" (' + best + ')', POLICIES.map(p => [p, out.orders[p][best]]));
waveTable('Best order for "both" (' + best + ')', POLICIES.map(p => [p, out.orders[p][best]]));
console.log('\n## Win rate by upgrade order (rows) and policy (columns)');
console.log('order          ' + POLICIES.map(p => p.padStart(8)).join(''));
for (const k of [...ORDERS.map(o => o.join('>')), 'adaptive']) { console.log(k.padEnd(15) + POLICIES.map(p => pct(out.orders[p][k].winRate).padStart(8)).join('')); }
