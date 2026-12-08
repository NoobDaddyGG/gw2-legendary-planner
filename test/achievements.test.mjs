import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkAchievements, progressOf } from '../lib/achievements.mjs';

const list = [
  { id: 1, name: 'Vision I', requirement: 'Do A', tiers: [{ count: 3 }], bits: [{ type: 'Text', text: 'a' }, { type: 'Item', id: 50 }], rewards: [{ type: 'Coins', count: 5 }] },
  { id: 2, name: 'Vision II', requirement: 'Kneel', tiers: [{ count: 5 }, { count: 10 }], prerequisites: [1], rewards: [{ type: 'Item', id: 900, count: 1 }] },
  { id: 3, name: 'Other', tiers: [{ count: 1 }], rewards: [{ type: 'Item', id: 777 }] },
];

test('achievement rewarding a tree item is linked with its prerequisite chain', () => {
  const { ach, achFor } = linkAchievements(list, [900]);
  assert.deepEqual(achFor, { 900: [2] });
  assert.deepEqual(Object.keys(ach).sort(), ['1', '2']);
  assert.equal(ach[2].max, 10);
  assert.deepEqual(ach[1].bits, [['t', 'a'], ['i', 50]]);
});

test('progress uses the account row, defaults to not started', () => {
  const { ach } = linkAchievements(list, [900]);
  const mine = new Map([[2, { id: 2, current: 4, max: 10, done: false, bits: [] }]]);
  assert.deepEqual(progressOf(2, ach[2], mine), { done: false, current: 4, max: 10, bitsDone: new Set() });
  assert.equal(progressOf(1, ach[1], mine).current, 0);
});
