import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan } from '../docs/planner.js';
import { rankAll } from '../docs/rank.js';

// 1 <- 2 x1 + 5 x2 ; 2 <- 3 x10 (craftable but 3 is pricey) ; 5 = Lump of Mithrillium <- 6 x1
const recipes = {
  1: [{ src: 'craft', out: 1, ing: [[2, 1], [5, 2]] }],
  2: [{ src: 'craft', out: 1, ing: [[3, 10]] }],
  5: [{ src: 'craft', out: 1, ing: [[6, 1]] }],
  7: [{ src: 'craft', out: 1, ing: [[8, 1]] }],
};
const items = { 1: { n: 'Legend' }, 2: { n: 'Lodestone' }, 3: { n: 'Core' }, 5: { n: 'Lump of Mithrillium' }, 6: { n: 'Ore' }, 7: { n: 'Other' }, 8: { n: 'Gift' } };
const prices = new Map([[2, 50], [3, 10], [6, 1]]);
const H = (o) => new Map(Object.entries(o).map(([k, v]) => [+k, { total: v, where: new Map() }]));

test('buys when cheaper, crafts when the account already holds the ingredients', () => {
  assert.deepEqual([...plan(1, recipes, new Map(), undefined, prices).missing].sort(), [[2, 1], [6, 2]]);
  const p = plan(1, recipes, H({ 3: 10 }), undefined, prices);
  assert.equal(p.missing.has(2), false);
  assert.equal(p.used.get(3), 10);
});

test('ranking: daily gate sets days, fewer days first, owned go to the end', () => {
  const rows = rankAll({ legendaries: [7, 1], recipes, items }, new Map(), new Set(), prices);
  assert.deepEqual(rows.map((r) => [r.id, r.days, r.unknown]), [[1, 2, 0], [7, 0, 1]]);
  assert.equal(rows[0].gold, 52);
  const own = rankAll({ legendaries: [7, 1], recipes, items }, new Map(), new Set([1]), prices);
  assert.equal(own[1].id, 1);
});

test('vendor offer: the one the wallet can pay wins, else karma before laurels', () => {
  const r = { 9: [{ src: 'craft', out: 1, ing: [[4, 3]] }], 4: [{ src: 'vendor', out: 1, ing: [['c3', 1]] }, { src: 'vendor', out: 1, ing: [['c2', 2100]] }] };
  assert.deepEqual([...plan(9, r, new Map()).missing], [['c2', 6300]]);
  const wallet = new Map([['c3', { total: 5, where: new Map() }]]);
  assert.equal(plan(9, r, wallet).used.get('c3'), 3);
});

test('reward-only part makes crafting lose to buying the finished item', () => {
  const r = { 1: [{ src: 'craft', out: 1, ing: [[2, 1]] }], 2: [{ src: 'craft', out: 1, ing: [[3, 1], [4, 1]] }] };
  const p = plan(1, r, new Map(), undefined, new Map([[2, 500], [3, 1]]));
  assert.deepEqual([...p.missing], [[2, 1]]);
});

test('Vision case: all materials owned but the precursor collection unfinished is not 100%', () => {
  const data = {
    legendaries: [100],
    recipes: { 100: [{ src: 'mf', out: 1, ing: [[101, 1], [102, 1]] }] }, // legendary <- Glimpse + Tribute
    items: { 100: { n: 'Vision' }, 101: { n: 'Glimpse' }, 102: { n: 'Mystic Tribute' } },
    ach: { 1: { n: 'Vision I', max: 4, pre: [], bits: [] }, 2: { n: 'Vision II', max: 10, pre: [1], bits: [], reward: [[101, 1]] } },
    achFor: { 101: [2] },
  };
  const holdings = new Map([[102, { total: 1, where: new Map() }]]);
  const progress = new Map([[1, { id: 1, done: true, current: 4, max: 4 }], [2, { id: 2, current: 3, max: 10 }]]);
  const [r] = rankAll(data, holdings, new Set(), new Map([[102, 1000]]), progress);
  assert.equal(r.unknown, 0);
  assert.deepEqual(r.collections[0].chain.map((c) => [c.id, c.current, c.max]), [[1, 4, 4], [2, 3, 10]]);
  assert.equal(r.colDone, 7);
  assert.ok(r.covered < 1 && r.covered > 0.5);
  assert.equal(r.plan.tree.kids[0].how, 'missing');
});
