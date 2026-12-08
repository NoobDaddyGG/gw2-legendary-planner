import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromOfficial, fromWiki, addRecipe, closure } from '../lib/recipes.mjs';

const rec = (id, n) => ({ 'Has ingredient id': { item: [id] }, 'Has ingredient quantity': { item: [n] } });

test('wiki Mystic Forge row parses (Gift of Fortune)', () => {
  const row = { printouts: { 'Has output game id': [19626], 'Has output quantity': [1], 'Has ingredient with id': [rec(19675, 77), rec(19721, 250), rec(19673, 1), rec(19672, 1)] } };
  assert.deepEqual(fromWiki(row), [19626, { src: 'mf', out: 1, ing: [[19675, 77], [19721, 250], [19673, 1], [19672, 1]] }]);
});

test('incomplete wiki rows are skipped', () => {
  assert.equal(fromWiki({ printouts: { 'Has output game id': [1], 'Has ingredient with id': [rec(null, 1)] } }), null);
});

test('official recipe keeps currency ingredients separate', () => {
  const r = fromOfficial({ output_item_id: 5, ingredients: [{ type: 'Item', id: 2, count: 3 }, { type: 'Currency', id: 1, count: 100 }] });
  assert.deepEqual(r.ing, [[2, 3], ['c1', 100]]);
});

test('closure walks the tree, dedupes, and lists leaves', () => {
  const m = new Map();
  addRecipe(m, 100, { src: 'mf', out: 1, ing: [[10, 1], [11, 250]] });
  addRecipe(m, 100, { src: 'mf', out: 1, ing: [[10, 1], [11, 250]] }); // duplicate
  addRecipe(m, 10, { src: 'craft', out: 1, ing: [[12, 5], ['c1', 3]] });
  const { recipes, leaves } = closure([100], m);
  assert.equal(recipes[100].length, 1);
  assert.deepEqual(Object.keys(recipes).sort(), ['10', '100']);
  assert.deepEqual(leaves.sort(), [11, 12]);
});

test('wiki vendor row becomes a vendor recipe; unknown currency skips it', async () => {
  const { fromVendor } = await import('../lib/recipes.mjs');
  const row = { fulltext: 'Miyani#vendor6', printouts: { 'Sells item': [{ fulltext: 'Eldritch Scroll' }], 'Has item quantity': [1],
    'Has item cost': [{ 'Has item value': { item: ['50'] }, 'Has item currency': { item: ['Spirit Shard'] } }] } };
  const ids = new Map([['Spirit Shard', 'c23']]);
  assert.deepEqual(fromVendor(row, (n) => ids.get(n)), ['Eldritch Scroll', { src: 'vendor', out: 1, ing: [['c23', 50]], vendor: 'Miyani' }]);
  assert.equal(fromVendor(row, () => undefined), null);
});
