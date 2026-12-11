// QA: every legendary through several account states; prints any rule that breaks.
// node scripts/qa-states.mjs   (uses audit/prices.json from verify.mjs)
import { readFile } from 'node:fs/promises';
import { rankAll } from '../docs/rank.js';
const data = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const prices = new Map(JSON.parse(await readFile('audit/prices.json', 'utf8')));
const n = (i) => data.items[i]?.n || i;
const H = (m) => new Map([...m].map(([i, k]) => [i, { total: k, where: new Map([['bank', k]]) }]));
const fails = [];
const bad = (who, msg) => fails.push(`${who}: ${msg}`);
const allDone = new Map(Object.keys(data.ach).map((a) => [Number(a), { id: Number(a), done: true, current: 99, max: 99 }]));

const empty = rankAll(data, new Map(), new Set(), prices, null);
for (const r of empty) {
  const who = r.name;
  if (r.unknown) bad(who, `empty account has unknown items: ${r.blockers.filter((b) => b.days === null).map((b) => n(b.id))}`);
  if (!(r.covered >= 0 && r.covered < 1)) bad(who, `empty account covered ${r.covered}`);
  if (!Number.isFinite(r.gold) || !Number.isFinite(r.days)) bad(who, 'gold or days not a number');
  if (r.complete || r.owned) bad(who, 'empty account shows owned');
}
// Owned with every copy: complete, 100%, nothing to do.
for (const r of rankAll(data, new Map(), new Set(data.legendaries), prices, allDone,
  new Map(data.legendaries.map((id) => [id, data.armoryMax?.[id] || 1])))) {
  if (!r.complete || r.covered !== 1 || r.days || r.gold) bad(r.name, `fully owned but covered ${r.covered}, ${r.days}d, ${r.gold}c`);
}
// Owned once where the armory holds more: not complete, a plan for the next copy.
for (const r of rankAll(data, new Map(), new Set(data.legendaries), prices, null, new Map(data.legendaries.map((id) => [id, 1])))) {
  const max = data.armoryMax?.[r.id] || 1;
  if (max > 1 && (r.complete || r.covered === 1)) bad(r.name, `1 of ${max} copies shown as complete`);
  if (max === 1 && !r.complete) bad(r.name, 'only one copy allowed but not complete');
}
// Account that holds every missing item of the empty plan: nothing may be missing any more.
for (const r0 of empty) {
  const hold = new Map([...r0.plan.missing].filter(([i]) => i !== 'c1'));
  const [r] = rankAll(data, H(hold), new Set(), prices, null, null, { only: [r0.id] });
  // Held materials can make crafting cheaper than buying a part, which may add a coin-vendor item
  // (Thermocatalytic Reagent): allowed. Anything else left is a problem.
  const coinOnly = (i) => (data.recipes[i] || []).some((x) => x.src === 'vendor' && x.ing.every(([c]) => c === 'c1')) || prices.get(i) < 2000;
  const left = [...r.plan.missing].filter(([i, k]) => i !== 'c1' && k > 0 && !coinOnly(i));
  if (left.length) bad(r0.name, `holds the whole shopping list but still missing: ${left.slice(0, 4).map(([i, k]) => k + ' ' + n(i)).join(', ')}`);
  // Coin paid to vendors is always counted (wallet gold is not reserved), so only Trading Post buys count here.
  const coin = r0.plan.missing.get('c1') || 0;
  if (r.gold > coin + 10000) bad(r0.name, `holds everything but still ${Math.round((r.gold - coin) / 1e4)}g to buy on the Trading Post`);
}
// Every collection done but rewards used up: only "given once" notices may be unknown.
for (const r of rankAll(data, new Map(), new Set(), prices, allDone)) {
  const u = r.blockers.filter((b) => b.days === null && !b.once);
  if (u.length) bad(r.name, `collections done: unknown ${u.map((b) => n(b.id))}`);
  if (r.collections.some((c) => !c.unlock && c.chain.some((x) => !x.done))) bad(r.name, 'collections done but a route still shows open steps');
}
// Steps can be followed in order: parts, the recipe sheet and the skin unlock come before the step using them.
for (const r of empty) r.plan.steps.forEach((st, k) => {
  for (const x of [...st.ing.map(([i]) => i), ...(st.sheet || []), st.unlock].filter(Boolean)) {
    const j = r.plan.steps.findIndex((s) => s.id === x);
    if (j > k) bad(r.name, `${n(x)} comes after the step that needs it`);
  }
});
// No legendary is ever bought whole, also not as a part of another (Sunrise and Twilight for Eternity).
const legs = new Set(data.legendaries);
for (const r of empty) for (const [i] of r.plan.missing) if (legs.has(i) && i !== r.id) bad(r.name, `buys the legendary ${n(i)} whole`);
// A part that only comes from a held item takes that item (Eternity from Memory of Sunrise/Twilight).
for (const r0 of empty) for (const st of r0.plan.steps) {
  const rs = data.recipes[st.id] || [];
  const alt = rs.find((x) => x.ing !== st.ing && x.ing.some(([i]) => typeof i === 'number' && !data.recipes[i] && !prices.has(i) && !data.earned?.[i] && !data.achFor?.[i]));
  if (!alt) continue;
  const times = Math.ceil(st.crafts * st.out / (alt.out || 1));
  const hold = new Map(alt.ing.filter(([i]) => typeof i === 'number').map(([i, k]) => [i, k * times]));
  const [r] = rankAll(data, H(hold), new Set(), prices, null, null, { only: [r0.id] });
  if (![...hold.keys()].every((i) => r.plan.used.get(i))) bad(r0.name, `holds ${[...hold.keys()].map(n)} but the plan does not use them`);
}
// A legendary that only comes from collections: coverage is the share of collection steps done.
for (const r of rankAll(data, new Map(), new Set(), prices, null)) {
  if (r.colTotal && [...r.plan.missing.keys()].every((i) => r.collections.some((c) => c.id === i && !c.unlock)) && !r.plan.used.size
    && r.covered !== r.colDone / r.colTotal && !r.blockers.length) bad(r.name, `collection-only but covered ${r.covered}`);
}
// Every recipe learned and every skin unlocked: no recipe sheet or skin-unlock item is planned.
const allRs = Object.values(data.recipes).flat();
const known = new Set(allRs.map((r) => r.learn).filter(Boolean)), skins = new Set(allRs.map((r) => r.reqSkin).filter(Boolean));
const unlockIds = new Set([...(data.sheetIds || []), ...allRs.map((r) => r.unlock).filter(Boolean)]);
for (const r of rankAll(data, new Map(), new Set(), prices, null, null, { known, skins })) {
  const extra = [...r.plan.steps.map((s) => s.id), ...r.plan.missing.keys()].filter((i) => unlockIds.has(i) && !r.plan.tree.kids.some((k) => k.id === i));
  if (extra.length) bad(r.name, `all recipes and skins known but still plans ${[...new Set(extra)].map(n).join(', ')}`);
}
// Without that knowledge, every planned sheet is a real step: sold somewhere, or from a collection.
for (const r of empty) for (const [i] of r.plan.missing) if (data.sheetIds?.includes(i) && !prices.has(i) && !data.earned?.[i] && !r.collections.some((c) => c.id === i)) bad(r.name, `recipe sheet ${n(i)} has no source`);
console.log(fails.length ? fails.join('\n') : 'all states pass', `\nlegendaries ${data.legendaries.length}, problems ${fails.length}`);
