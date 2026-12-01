const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../sim');

function run(call_at) {
  const s = E.newGame(42);
  E.setStaff(s, 2);
  while (s.phase === 'playing') {
    if (s.minute === call_at) E.setStaff(s, 4);
    E.step(s);
  }
  return s;
}

test('same first rush rewards an earlier call with earlier pickups', () => {
  const early = run(9), late = run(20);
  assert.deepEqual(early.plan, late.plan);
  assert.equal(early.orders.find(o => o.id === 'W1-06').dispatchedAt, 16);
  assert.equal(late.orders.find(o => o.id === 'W1-06').dispatchedAt, 19);
  assert.equal(early.waveStats[0].late, 1);
  assert.equal(late.waveStats[0].late, 4);
});
