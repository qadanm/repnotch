import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextPin, defer, isComplete, restLeft } from './decisions.mjs';
const one = { machine: 'A', load: 50, reps: 12, reserve: true };
const pair = [one, one],
  stack = [60, 50, 55, 55, 0, -1, NaN];
for (const [label, id, pins, prev, expected, why] of [
  ['no fabricated first load', 'A', stack, [], null, 'new-machine'],
  ['no cross-machine carry', 'B', stack, pair, null, 'new-machine'],
  ['reject mixed machines', 'A', stack, [{ ...one, machine: 'B' }, one], null, 'new-machine'],
  ['stack has changed', 'A', [60], pair, null, 'check-stack'],
  ['two easy sets and real pin', 'A', stack, pair, 55, 'one-notch'],
  ['too far between pins', 'A', [50, 60], pair, 50, 'gap'],
  ['top of stack', 'A', [45, 50], pair, 50, 'top'],
  ['only one set', 'A', stack, [one], 50, 'repeat'],
  ['unknown effort', 'A', stack, [{ ...one, reserve: undefined }, one], 50, 'repeat'],
  ['effort too high', 'A', stack, [one, { ...one, reserve: false }], 50, 'repeat'],
  ['eleven reps', 'A', stack, [one, { ...one, reps: 11 }], 50, 'repeat'],
  ['load changed', 'A', stack, [{ ...one, load: 45 }, one], 50, 'repeat'],
])
  test(label, () => assert.deepEqual(nextPin(id, pins, prev), { load: expected, reason: why }));
test('defer preserves partial work and input order', () => {
  const q = [
    { id: 'a', sets: [one] },
    { id: 'b', sets: [] },
  ];
  assert.deepEqual(defer(q, 'a'), [q[1], q[0]]);
  assert.equal(q[0].id, 'a');
});
test('each planned station exactly once', () => {
  const a = { id: 'a', sets: pair },
    b = { id: 'b', sets: pair };
  assert.equal(isComplete([b, a], ['a', 'b']), true);
  for (const bad of [
    [a, a],
    [a],
    [a, { ...b, sets: [one] }],
    [a, { ...b, sets: [one, { ...one, machine: 'C' }] }],
  ])
    assert.equal(isComplete(bad, ['a', 'b']), false);
});
test('timer survives suspension', () => {
  assert.equal(restLeft(90000, 30100), 60);
  assert.equal(restLeft(90000, 92000), 0);
});
