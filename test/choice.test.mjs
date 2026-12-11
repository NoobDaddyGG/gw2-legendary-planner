// Choice rewards (Eikasia), re-buy vendors and one-time rewards, on a tiny hand-made data set.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankAll } from '../docs/rank.js';

const data = {
  legendaries: [1, 2],
  items: { 1: { n: 'Gloves (Light)' }, 2: { n: 'Gloves (Medium)' }, 10: { n: 'Choice Box' }, 11: { n: 'Gift' }, 20: { n: 'Book' } },
  recipes: {
    1: [{ src: 'open', out: 1, ing: [[10, 1]] }, { src: 'vendor', out: 1, ing: [[11, 1]], vendor: 'Stranger' }],
    2: [{ src: 'open', out: 1, ing: [[10, 1]] }, { src: 'vendor', out: 1, ing: [[11, 1]], vendor: 'Stranger' }],
    11: [{ src: 'vendor', out: 1, ing: [['c1', 100]], vendor: 'Coin seller' }],
  },
  ach: { 500: { n: 'Meta', max: 5, bits: [], reward: [[10, 1]], leg: 1, sub: [] } },
  achFor: { 10: [500] },
  needs: {},
};
const prices = new Map();

test('choice box is used before the achievement is done', () => {
  const r = rankAll(data, new Map(), new Set(), prices, null).find((x) => x.id === 2);
  assert.equal(r.plan.tree.how, 'open');
});

test('after the achievement is done (box used), extra weights come from the vendor', () => {
  const progress = new Map([[500, { id: 500, done: true, current: 5, max: 5 }]]);
  const r = rankAll(data, new Map(), new Set([1]), prices, progress).find((x) => x.id === 2);
  assert.equal(r.plan.tree.how, 'vendor');
  assert.equal(r.gold, 100);
});

test('an unopened box still counts after the achievement is done', () => {
  const progress = new Map([[500, { id: 500, done: true, current: 5, max: 5 }]]);
  const holdings = new Map([[10, { total: 1, where: new Map() }]]);
  const r = rankAll(data, holdings, new Set(), prices, progress).find((x) => x.id === 2);
  assert.equal(r.plan.tree.how, 'open');
});
