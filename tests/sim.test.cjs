const test = require('node:test'), assert = require('node:assert/strict'), E = require('../sim');

// Play a full run with per-wave static (staff, buffer) and upgrade picks.
function run(seed, plan, picks = []) {
  const s = E.newGame(seed);
  for (let i = 0; i < 400 && s.phase !== 'finished'; i++) {
    if (s.phase === 'upgrade') { assert(E.buy(s, picks[s.wave] ?? 'skip')); continue; }
    const [staff, buffer] = plan[s.wave] ?? plan[plan.length - 1];
    E.setStaff(s, staff); E.setBuffer(s, buffer); E.step(s);
  }
  assert.equal(s.phase, 'finished');
  return s;
}

test('seed, demand and twists are reproducible and pressure rises', () => {
  assert.deepEqual(E.season(42, 1), E.season(42, 1));
  assert(E.season(42, 1).length > E.season(42, 0).length);
  assert(E.profiles[2].weather > E.profiles[0].weather);
  assert.equal(E.modifierFor(42, 0), 'calm');
  assert.deepEqual([E.modifierFor(42, 1), E.modifierFor(42, 2)], ['storm', 'traffic']);
  assert.deepEqual(run(42, [[3, 0]]).orders, run(42, [[3, 0]]).orders);
});

test('promise edits apply only to new orders; recruitment takes the call-up time', () => {
  const base = E.newGame(42), other = E.newGame(42);
  E.step(base); E.step(other);
  const old = other.orders[0].promise;
  E.setBuffer(other, 2); E.setStaff(other, 4);
  assert.equal(other.riders[3].openAt, 1 + E.profiles[0].callup);
  for (let i = 0; i < 3; i++) { E.step(base); E.step(other); }
  assert.equal(other.orders[0].promise, old);
  assert.equal(other.orders[1].promise - base.orders[1].promise, 2);
});

test('a queued house gets the next pickup, then dispatch returns to the ordinary queue', () => {
  const baseline = E.newGame(42, 2), priority = E.newGame(42, 2);
  while (priority.minute < 16) { E.step(baseline); E.step(priority); }
  assert.equal(E.prioritize(priority, 'W1-01'), false, 'An already dispatched order is ineligible');
  assert.equal(E.prioritize(priority, 'W1-06'), true);
  E.step(baseline); E.step(priority);
  assert.equal(priority.priority, null, 'The priority is consumed on real pickup');
  while (baseline.phase === 'playing') E.step(baseline);
  while (priority.phase === 'playing') E.step(priority);
  const ticket = s => s.orders.find(o => o.id === 'W1-06');
  assert.deepEqual([ticket(baseline).dispatchedAt,ticket(baseline).outcome,baseline.waveStats[0].ontime], [19,'late',4]);
  assert.deepEqual([ticket(priority).dispatchedAt,ticket(priority).outcome,priority.waveStats[0].ontime], [16,'ontime',5]);
  assert.equal(priority.orders.find(o => o.id === 'W1-05').dispatchedAt, 19);
  assert.equal(priority.staff, baseline.staff);
});

test('trip estimates reveal route length and known closures while hiding route variation', () => {
  const s = E.newGame(42, 2);
  while (s.phase === 'playing') E.step(s);
  const withData = structuredClone(s);
  assert(E.buy(s, 'skip'));
  assert(E.buy(withData, 'science'));
  const route = { distance: 4, closure: 3, variation: 1 };
  assert.equal(E.estimateTravel(s, route), 5);
  assert.equal(E.estimateTravel(withData, route), 8);
  assert.equal(E.estimateTravel(withData, {...route, variation: -1}), 8);
});

test('re-enabling a rider who is mid-delivery does not delay that delivery', () => {
  const s = E.newGame(42); E.setStaff(s, 4);
  let checked = false;
  for (let i = 0; i < 40 && !checked; i++) {
    E.step(s);
    const r = s.riders.slice(1).find(r => r.job && r.openAt > s.minute);
    if (!r) continue;
    const due = r.openAt;
    const index = s.riders.indexOf(r);
    E.setStaff(s, index);
    assert.equal(E.recruitment(s).delay, due - s.minute);
    assert(E.setStaff(s, index + 1));
    assert.equal(r.benched, false);
    assert.equal(r.openAt, due);
    checked = true;
  }
  assert(checked);
  // Benching and restoring an idle rider within the same minute is free too.
  const t = E.newGame(42);
  E.setStaff(t, 2); E.setStaff(t, 3);
  assert.equal(t.riders[2].openAt, 0);
});

test('one unpaid recruit at a time, even when requesting a full roster', () => {
  const s = E.newGame(42, 2);
  assert.deepEqual(E.recruitment(s), {pending: null, delay: 2, rate: .55});
  assert(E.setStaff(s, 5));
  assert.equal(s.staff, 3);
  assert.equal(E.setStaff(s, 5), false);
  assert.equal(E.recruitment(s).pending.openAt, 2);
  assert.equal(E.paidRiders(s), 2);
  E.step(s);
  assert.equal(E.setStaff(s, 4), false);
  E.step(s);
  assert.equal(s.wages, 2.20);
  assert.equal(E.paidRiders(s), 3);
  assert.equal(E.recruitment(s).pending, null);
  assert(E.setStaff(s, 5));
  assert.equal(s.staff, 4);
  E.step(s);
  assert.equal(s.wages, 3.85);
  assert(E.setStaff(s, 3));
  assert.equal(E.recruitment(s).pending, null);
  assert(E.setStaff(s, 4));
  assert.equal(E.recruitment(s).pending.openAt, 4, 'cancel and recall preserves the original arrival');
});

test('at the time limit riders en route finish; undelivered orders not yet due are not late', () => {
  const s = E.newGame(42);
  for (let i = 0; i < 400 && s.phase === 'playing'; i++) { E.setStaff(s, 1); E.setBuffer(s, 3); E.step(s); }
  const list = s.orders.filter(o => o.wave === 0);
  const dispatched = list.filter(o => o.dispatchedAt != null);
  assert(dispatched.every(o => o.arrivedAt != null), 'dispatched orders are delivered');
  const undelivered = list.filter(o => o.failed);
  assert(undelivered.length > 0);
  for (const o of undelivered) assert.equal(o.outcome, o.resolvedAt > o.promise + 1 ? 'late' : 'undelivered');
  const m = E.metrics(s);
  assert.equal(m.ontime + m.late + m.early + m.undelivered, m.settled);
});

test('end-of-wave purchase is distinct, paid and once per break', () => {
  for (const key of Object.keys(E.upgrades)) {
    const s = E.newGame(42);
    for (let i = 0; i < 120 && s.phase === 'playing'; i++) E.step(s);
    assert.equal(s.phase, 'upgrade');
    const prior = s.cash;
    assert(E.buy(s, key));
    assert.equal(Math.round((prior - s.cash) * 100) / 100, E.upgrades[key].cost);
    assert.equal(s.levels[key], 1); assert.equal(s.wave, 1);
    assert.equal(E.buy(s, key), false);
    if (key === 'fleet') { assert.equal(E.cap(s), 7); assert.equal(E.callup(s), E.profiles[1].callup - 1); }
    if (key === 'infra') assert.equal(s.lanes.length, 3);
  }
});

test('upgrade preview replays the last wave with the upgrade owned', () => {
  const s = E.newGame(42);
  for (let i = 0; i < 120 && s.phase === 'playing'; i++) { E.setStaff(s, 2); E.step(s); }
  const skip = E.previewUpgrade(s, 'skip'), actual = s.waveStats[0];
  assert.equal(skip.ontime, actual.ontime);
  assert.equal(skip.late, actual.late);
  const fleet = E.previewUpgrade(s, 'fleet');
  assert(fleet.riderWait <= actual.riderWait);
  assert.equal(s.phase, 'upgrade', 'preview leaves the real game untouched');
});

test('upgrade replay restores two riders already on deliveries in the same minute', () => {
  const s = E.newGame(20);
  while (s.minute < 16) E.step(s);
  assert(s.riders.slice(1).every(r => r.job !== null));
  E.setStaff(s, 1);
  E.step(s);
  assert(E.setStaff(s, 2));
  assert(E.setStaff(s, 3));
  while (s.phase === 'playing') E.step(s);
  assert.equal(E.previewUpgrade(s, 'skip').wages, s.wages);
});

test('overpromising has tradeoffs and idling does not meet the contract', () => {
  const ordinary = run(42, [[2, 1], [5, 2], [6, 2]], ['fleet']);
  const excessive = run(42, [[2, 3], [5, 3], [6, 3]], ['fleet']);
  assert(ordinary.won);
  assert(E.metrics(excessive, true).early > E.metrics(ordinary, true).early);
  assert(excessive.cash < ordinary.cash);
  const baseline = run(42, [[3, 0]]);
  assert.equal(baseline.won, false);
  assert.equal(E.metrics(baseline, true).settled, baseline.orders.length);
});

test('two different investment orders can win seed 42 when staffing and promises adapt by wave', () => {
  assert.equal(run(42, [[2, 1], [5, 2], [6, 2]], ['fleet', 'skip']).won, true);
  assert.equal(run(42, [[2, 2], [5, 2], [7, 2]], ['skip', 'fleet']).won, true);
});
