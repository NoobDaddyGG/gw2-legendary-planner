import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectHoldings, plan, locations, readAccount } from '../docs/planner.js';

// Mini tree modelled on Bolt: Legend <- Precursor + GiftA + GiftB ; GiftA <- 250 Ecto + 77 Clover ; GiftB <- 1 Shard + 'c2' x 1000 karma
const R = {
  1: [{ src: 'mf', out: 1, ing: [[2, 1], [3, 1], [4, 1]] }],
  3: [{ src: 'mf', out: 1, ing: [[10, 250], [11, 77]] }],
  4: [{ src: 'craft', out: 1, ing: [[12, 1], ['c2', 1000]] }],
  11: [{ src: 'mf', out: 2, ing: [[13, 5]] }],
};

test('collectHoldings merges all locations and keeps where', () => {
  const { holdings, ownedLegendaries } = collectHoldings({
    materials: [{ id: 10, count: 200 }],
    bank: [null, { id: 10, count: 30 }, { id: 3, count: 1 }],
    shared: [null],
    wallet: [{ id: 2, value: 5000 }],
    characters: [{ name: 'Amlan', bags: [{ id: 99, inventory: [{ id: 10, count: 5 }, null] }], equipment: [{ id: 2 }] }],
    armory: [{ id: 777, count: 1 }],
    delivery: { items: [{ id: 11, count: 4 }] },
  });
  assert.equal(holdings.get(10).total, 235);
  assert.deepEqual(locations(10, holdings), [{ where: 'Material storage', count: 200 }, { where: 'Bank', count: 30 }, { where: 'Amlan', count: 5 }]);
  assert.equal(holdings.get('c2').total, 5000);
  assert.equal(holdings.get(2).where.get('Amlan (equipped)'), 1);
  assert.equal(holdings.get(11).total, 4);
  assert.ok(ownedLegendaries.has(777));
});

test('finished gift counts before its materials (top-down)', () => {
  const { holdings } = collectHoldings({ bank: [{ id: 3, count: 1 }, { id: 10, count: 250 }] });
  const p = plan(1, R, holdings);
  assert.equal(p.used.get(3), 1);
  assert.equal(p.used.get(10), undefined); // ecto NOT consumed, gift already made
  assert.deepEqual([...p.missing].sort(), [[12, 1], [2, 1], ['c2', 1000]].sort());
});

test('partial materials, multi-output recipes and currencies', () => {
  const { holdings } = collectHoldings({ materials: [{ id: 10, count: 100 }, { id: 13, count: 20 }], wallet: [{ id: 2, value: 400 }] });
  const p = plan(1, R, holdings);
  assert.equal(p.missing.get(10), 150);
  // 77 clovers, 2 per craft -> 39 crafts -> 195 of item 13; have 20
  assert.equal(p.missing.get(13), 175);
  assert.equal(p.missing.get('c2'), 600);
  assert.deepEqual(p.steps.map((s) => s.id), [11, 3, 4, 1]); // children before parents
});

test('one plan does not consume another plan\'s items', () => {
  const { holdings } = collectHoldings({ bank: [{ id: 3, count: 1 }] });
  plan(1, R, holdings);
  assert.equal(plan(1, R, holdings).used.get(3), 1);
});

test('readAccount rejects keys without needed permissions', async () => {
  const fake = async (url) => ({ ok: true, json: async () => (url.includes('tokeninfo') ? { permissions: ['account'] } : []) });
  await assert.rejects(readAccount('k', fake), /inventories, characters, wallet/);
});

test('plan stops at loops (promotion recipe needs its own output)', () => {
  const recipes = {
    1: [{ src: 'craft', out: 1, ing: [[2, 10]] }],
    2: [{ src: 'mf', out: 5, ing: [[2, 1], [3, 50]] }],
  };
  const p = plan(1, recipes, new Map());
  assert.deepEqual([...p.missing], [[2, 10]]);
  assert.deepEqual(p.steps.map((s) => s.id), [1]);
});
