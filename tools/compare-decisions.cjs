// Paired measurements with the same deterministic orders, cash and downstream controls.
const E = require('../sim');
const assert = require('node:assert/strict');

function finish(s, controls = () => {}) {
  while (s.phase === 'playing') {
    controls(s);
    E.step(s);
  }
  return s.waveStats[s.wave];
}

function lunch(seed, staff, callMinute) {
  const s = E.newGame(seed, staff);
  finish(s, () => {
    if (s.minute === callMinute) E.setStaff(s, staff + 2);
  });
  const o = s.orders[5];
  return {seed, staff, callMinute, ticket:o.id, wait:o.dispatchedAt-o.ready,
    pickup:o.dispatchedAt, outcome:o.outcome, fare:o.payout, wages:s.wages, late:s.waveStats[0].late};
}

const first = [];
const next = [];
const repeat = [];
for (const seed of [42,1,2,3,4,5,6,7,8,9,10]) {
  for (const staff of [2,3]) for (const minute of [9,20]) first.push(lunch(seed,staff,minute));
  const shop = E.newGame(seed,2);
  E.setBuffer(shop,1);
  finish(shop);
  for (const pick of ['skip','infra','fleet','science']) {
    const s = structuredClone(shop);
    assert(E.buy(s,pick));
    const wave = finish(s, () => E.setStaff(s,4));
    next.push({seed,twist:E.modifierFor(seed,1),pick,ontime:wave.ontime,prepWait:wave.prepWait,
      riderWait:wave.riderWait,wages:wave.wages,cash:s.cash});
    if (pick !== 'fleet') continue;
    for (const second of ['skip','fleet']) {
      const winter = structuredClone(s);
      if (!E.buy(winter,second)) continue;
      const result = finish(winter, () => E.setStaff(winter,4));
      repeat.push({seed,second,ontime:result.ontime,wages:result.wages,cash:winter.cash});
    }
  }
}
console.table(first);
console.table(next);
console.table(repeat);
