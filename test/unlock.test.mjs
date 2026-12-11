// Recipe sheets, skins a vendor needs first, crafting levels, and legendaries inside legendaries.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankAll } from '../docs/rank.js';

const data = {
  legendaries: [1, 5],
  items: { 1: { n: 'Leg' }, 2: { n: 'Precursor' }, 3: { n: 'Ore' }, 4: { n: 'Recipe: Precursor' }, 5: { n: 'Leg Two' },
    6: { n: 'Ascended Armor' }, 7: { n: 'Exotic Skin Piece' }, 8: { n: 'Leg Inside' } },
  recipes: {
    1: [{ src: 'mf', out: 1, ing: [[2, 1], [8, 1]] }],
    2: [{ src: 'craft', out: 1, ing: [[3, 10]], disc: ['Weaponsmith'], rating: 500, learn: 77, sheet: [4] }],
    4: [{ src: 'vendor', out: 1, ing: [['c1', 5000]], vendor: 'Miyani' }],
    5: [{ src: 'mf', out: 1, ing: [[6, 1]] }],
    6: [{ src: 'vendor', out: 1, ing: [['c1', 300]], vendor: 'Skirmish Supervisor', req: 'Skin (skin)', reqSkin: 900, unlock: 7 }],
    7: [{ src: 'vendor', out: 1, ing: [['c1', 200]], vendor: 'Reward track' }],
    8: [{ src: 'mf', out: 1, ing: [[3, 1]] }],
  },
  ach: {}, achFor: {}, needs: {},
};
const prices = new Map([[3, 100], [8, 1e9]]);
const row = (id, opt) => rankAll(data, new Map(), new Set(), prices, null, null, opt).find((x) => x.id === id);

test('a recipe the account does not know needs its sheet; a known one does not', () => {
  assert.equal(row(1).plan.steps.some((s) => s.id === 4), true);
  assert.equal(row(1).gold, 11 * 100 + 5000); // 10 ore for the precursor, 1 for the inner legendary
  assert.equal(row(1, { known: new Set([77]) }).plan.steps.some((s) => s.id === 4), false);
});

test('a legendary inside another is made, never bought whole', () => {
  assert.equal(row(1).plan.missing.has(8), false);
});

test('a vendor that needs a skin: plan the unlocking item unless the skin is unlocked', () => {
  assert.equal(row(5).gold, 300 + 200);
  assert.equal(row(5, { skins: new Set([900]) }).gold, 300);
});

test('crafting level too low is reported', () => {
  const r = row(1, { crafting: new Map([['Weaponsmith', 450]]) });
  assert.deepEqual(r.skills.map((k) => [k.rating, k.have]), [[500, 450]]);
  assert.equal(row(1, { crafting: new Map([['Weaponsmith', 500]]) }).skills.length, 0);
});
