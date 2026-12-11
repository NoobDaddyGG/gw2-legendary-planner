// Daily job: build the recipe trees for every legendary.
// Sources: official API (crafting recipes, legendary list, names, achievements) + wiki snapshots
// (docs/mf.json Mystic Forge, docs/vendors.json vendors) + hand-checked data/curated.json.
// Writes docs/recipes.json.
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { API, sleep, get, all, names } from '../lib/gw2api.mjs';
import { fromOfficial, fromWiki, addRecipe, closure } from '../lib/recipes.mjs';
import { linkAchievements } from '../lib/achievements.mjs';

const OUT = new URL('../docs/recipes.json', import.meta.url);
// Extra closure roots (collection items that cost materials), from docs/acquire.json (scripts/make-acquire.mjs).
const acquire = JSON.parse(await readFile(new URL('../docs/acquire.json', import.meta.url), 'utf8').catch(() => '{}'));
const extraRoots = acquire.roots || [];
// /v2/legendaryarmory without ids returns a plain list of item ids.
let legendaries = (await get(`${API}/legendaryarmory`)).data.map((x) => (typeof x === 'number' ? x : x.id));
if (legendaries.length < 50) throw new Error(`Only ${legendaries.length} legendaries found`);
const map = new Map();
for (const r of await all('recipes')) addRecipe(map, r.output_item_id, fromOfficial(r));
const officialCount = map.size;
// Mystic Forge recipes: snapshot of the wiki in docs/mf.json (scripts/snapshot-mf.mjs, run by hand because
// the wiki refuses GitHub Actions). Historical recipes and discontinued items are already removed there.
const mfRows = JSON.parse(await readFile(new URL('../docs/mf.json', import.meta.url), 'utf8'));
let mf = 0;
for (const [out, r] of mfRows) { addRecipe(map, out, r); mf++; }
const curated = JSON.parse(await readFile(new URL('../data/curated.json', import.meta.url), 'utf8'));
const treeIds = ({ recipes, leaves }) => [...new Set([...legendaries, ...Object.keys(recipes).map(Number), ...leaves])].filter((x) => Number.isInteger(x) && x > 0);
// Recipes learned from a recipe sheet (Gift of Metal, Gen 3 precursors): which sheet teaches them, from
// data/sheets.json (scripts/recipe-sheets.mjs reads every item once). The sheets join the trees so they get
// names, prices, vendors and collections. A recipe with no sheet is taught by a collection.
const sheetsOf = JSON.parse(await readFile(new URL('../data/sheets.json', import.meta.url), 'utf8'));
let tree = closure([...legendaries, ...extraRoots], map);
for (const rs of Object.values(tree.recipes)) for (const r of rs) {
  if (!r.learn) continue;
  if (sheetsOf[r.learn]) { r.sheet = sheetsOf[r.learn]; extraRoots.push(...r.sheet); } else delete r.learn;
}
tree = closure([...legendaries, ...extraRoots], map);
let info = await names(treeIds(tree));
const currencies = (await get(`${API}/currencies?ids=all`)).data;
const idByName = new Map([...info].map(([id, v]) => [v.name, id]));
for (const c of currencies) idByName.set(c.name, `c${c.id}`);
for (const [id, n] of Object.entries(acquire.hidden || {})) if (!idByName.has(n)) idByName.set(n, Number(id));
// Vendor cost names outside the trees (ids looked up once on the wiki) and wiki/API spelling differences.
const extraNames = JSON.parse(await readFile(new URL('../docs/names.json', import.meta.url), 'utf8'));
for (const [n, id] of Object.entries(extraNames.ids)) if (!idByName.has(n)) idByName.set(n, id);
for (const [a, n] of Object.entries(extraNames.aliases)) if (idByName.has(n)) idByName.set(a, idByName.get(n));

// Legendaries that come out of a container (Ancora from the Aetheric Anchor, Selachimorpha).
// Items from collection reward chests, and items salvaged from a collection's weapon (Spirit of ...).
for (const [id, c] of Object.entries(acquire.opens || {})) addRecipe(map, Number(id), { src: 'open', out: 1, ing: [[c, 1]] });
for (const [id, c] of Object.entries(acquire.salvage || {})) addRecipe(map, Number(id), { src: 'salvage', out: 1, ing: [[c, 1]] });
// Collection items traded to an NPC (e.g. 250 Basic Mithril Swords to a Master Weaponsmith), from the wiki.
for (const [id, t] of Object.entries(acquire.trades || {})) addRecipe(map, Number(id), { src: 'vendor', out: 1, ing: t.ing, vendor: `${t.npc} (trade)` });
for (const [target, [cont]] of Object.entries(curated.containers)) addRecipe(map, Number(target), { src: 'open', out: 1, ing: [[cont, 1]] });
// Hand-checked recipes the API and wiki snapshots miss, by target ids (several legendaries share a name,
// e.g. the three Eikasia weights): extra copies bought from the Mist Stranger after the free first one.
for (const r of curated.recipes || []) for (const t of r.targets) addRecipe(map, t, { src: r.src, out: 1, vendor: r.vendor, note: r.note,
  ing: r.ing.map(([n, k]) => { if (!idByName.has(n)) throw new Error(`curated recipe: unknown ${n}`); return [idByName.get(n), k]; }) });
// The containers bring new items into the trees (Agaleus, Gift of the Seas, ...): name them before vendors.
tree = closure([...legendaries, ...extraRoots], map);
for (const [id, v] of await names(treeIds(tree).filter((id) => !info.has(id)))) { info.set(id, v); if (!idByName.has(v.name)) idByName.set(v.name, id); }
legendaries = legendaries.filter((id) => !curated.hide.includes(info.get(id)?.name));

// Vendor offers (karma, spirit shards, coin, ...): wiki snapshot in docs/vendors.json,
// collected in a browser because the wiki refuses Actions. Format: [item, [[qty, [[n, currency]], vendor]]].
let vendor = 0;
const unknownCost = new Set();
for (const [item, offers] of JSON.parse(await readFile(new URL('../docs/vendors.json', import.meta.url), 'utf8'))) {
  for (const [out, cost, who, rebuyName] of offers) {
    const COIN = { Gold: 10000, Silver: 100, Copper: 1 };
    const ing = cost.map(([n, c]) => (COIN[c] ? ['c1', n * COIN[c]] : [idByName.get(c), n]));
    if (!idByName.has(item)) continue;
    if (ing.some(([i]) => i == null)) { for (const [n, c] of cost) if (!idByName.has(c) && !COIN[c]) unknownCost.add(c); continue; }
    // Re-buy offers (Grandmaster Craftsman Hobbs) only sell after the collection that first gives the item.
    addRecipe(map, idByName.get(item), { src: 'vendor', out, ing, vendor: who, ...(rebuyName ? { rebuy: rebuyName } : {}), ...(curated.vendorNotes?.[item] ? { note: curated.vendorNotes[item] } : {}) });
    vendor++;
  }
}
// Offers found by item id (docs/vendors-id.json): items sold under a variant of a shared name
// (ascended Triumphant Hero's armor) and recipe sheets. Same offer format, keyed by id.
// Offers that need a skin first (docs/skins.json, scripts/wiki-skins.mjs): ascended Triumphant Hero's armor
// needs the exotic Triumphant skin, Hobbs re-sells precursor parts only to who has the precursor's skin.
// r.reqSkin = skin id; r.unlock = an item that unlocks it and can be planned (not the precursor itself).
const skinsReq = JSON.parse(await readFile(new URL('../docs/skins.json', import.meta.url), 'utf8').catch(() => '{}'));
const precursors = new Set(legendaries.flatMap((l) => (map.get(l) || []).flatMap((r) => r.ing.map(([i]) => i))));
const skinOf = (req, id) => {
  const name = (req || '').split('; ').find((x) => skinsReq[x]);
  if (!name) return {};
  const s = skinsReq[name];
  let by = s.by.filter((x) => x !== id && !precursors.has(x));
  // Tier skins listed with no item: the item of the same name (ascended Triumphant Hero's piece).
  if (!s.by.length) by = [...info].filter(([x, v]) => v.name === name.replace(/ \(skin\)$/, '') && v.rarity === 'Ascended' && x !== id).map(([x]) => x);
  if (by.length) extraRoots.push(by[0]);
  return { reqSkin: s.id, ...(by.length ? { unlock: by[0] } : {}) };
};
for (const [id, offers] of JSON.parse(await readFile(new URL('../docs/vendors-id.json', import.meta.url), 'utf8').catch(() => '[]'))) {
  for (const [out, cost, who, rebuyName, req] of offers) {
    const COIN = { Gold: 10000, Silver: 100, Copper: 1, Coin: 1 };
    const ing = cost.map(([n, c]) => (COIN[c] ? ['c1', n * COIN[c]] : [idByName.get(c), n]));
    if (ing.some(([i]) => i == null)) { for (const [n, c] of cost) if (!idByName.has(c) && !COIN[c]) unknownCost.add(c); continue; }
    addRecipe(map, id, { src: 'vendor', out, ing, vendor: who, ...(rebuyName ? { rebuy: rebuyName } : {}), ...(req ? { req, ...skinOf(req, id) } : {}) });
    vendor++;
  }
}
if (unknownCost.size) console.log('vendor costs with unknown ids (offer skipped):', [...unknownCost].join(' | '));
tree = closure([...legendaries, ...extraRoots], map);
const { recipes, leaves } = tree;
const extra = treeIds(tree).filter((id) => !info.has(id));
for (const [id, v] of await names(extra)) info.set(id, v);

// Collections and achievements that reward tree items (e.g. Glimpse for Vision), with prerequisites.
// Paging /v2/achievements returns 500s, so fetch the id list and then batches of 200 ids.
const achIds = (await get(`${API}/achievements`)).data;
// Some ids make a whole batch fail with 500: retry once, then split into chunks of 25 and skip
// any chunk that still fails (logged), so the build always finishes in time.
const achList = [];
let achSkipped = 0;
for (let i = 0; i < achIds.length; i += 200) {
  const ids = achIds.slice(i, i + 200);
  try { achList.push(...(await get(`${API}/achievements?ids=${ids.join(',')}`, 1)).data); }
  catch {
    for (let j = 0; j < ids.length; j += 25) {
      try { achList.push(...(await get(`${API}/achievements?ids=${ids.slice(j, j + 25).join(',')}`, 0)).data); }
      catch { achSkipped += ids.slice(j, j + 25).length; }
    }
  }
  await sleep(250);
}
console.log('achievements', achList.length, 'skipped', achSkipped);
// Re-buy vendor offers name the collection they need: turn the name into its achievement id.
const achIdByName = new Map(achList.map((a) => [a.name, a.id]));
// Vendor requirements that name an achievement (the vendor sells only after it): plan that achievement.
for (const rs of Object.values(recipes)) for (const r of rs) {
  if (!r.req) continue;
  const ids = r.req.split('; ').map((n) => achIdByName.get(n)).filter(Boolean);
  if (ids.length) r.reqAch = ids;
}
for (const [id, rs] of Object.entries(recipes)) recipes[id] = rs.filter((r) => {
  if (typeof r.rebuy !== 'string') return true;
  r.rebuy = achIdByName.get(r.rebuy);
  return r.rebuy != null;
});
const { ach, achFor } = linkAchievements(achList, treeIds(tree), Object.values(recipes).flat().flatMap((r) => r.reqAch || []));
// Hand-checked collection data (docs/acquire.json): sub-collections, how-to text per row, extra costs,
// collections that give a legendary directly (rewards the API does not list).
const achById = new Map(achList.map((a) => [a.id, a]));
for (const [id, c] of Object.entries(acquire.coll || {})) {
  const a = achById.get(Number(id)), tiers = a?.tiers || [];
  ach[id] = { n: c.n, req: a?.requirement || a?.description || ach[id]?.req || '', max: tiers.length ? tiers[tiers.length - 1].count : 1,
    bits: c.bits, pre: c.pre, sub: c.sub, reward: c.reward, how: c.how, ...(c.leg ? { leg: 1 } : {}) };
}
// Hand-checked play time for long collections (Seasons of the Dragons: 24 Return metas).
for (const [n, d] of Object.entries(curated.collDays || {})) {
  const a = Object.keys(ach).find((x) => ach[x].n === n);
  if (!a) throw new Error(`collDays: unknown collection ${n}`);
  ach[a].days = d;
}
for (const [item, [a, k]] of Object.entries(acquire.gives || {})) {
  (achFor[item] ||= []).includes(a) || achFor[item].push(a);
  if (!ach[a].reward.some(([i]) => i === Number(item))) ach[a].reward.push([Number(item), k]);
}
const bitItems = [...new Set(Object.values(ach).flatMap((a) => a.bits.filter((b) => b[0] === 'i').map((b) => b[1])))].filter((id) => !info.has(id));
for (const [id, v] of await names(bitItems)) info.set(id, v);

for (const [id, n] of Object.entries(acquire.hidden || {})) if (!info.has(Number(id))) info.set(Number(id), { name: n });
const noRecipe = legendaries.filter((id) => !recipes[id] && !achFor[id]);
// How many copies the legendary armory holds per item (rings and one-handed weapons: 2, sigils/runes more).
const armoryMax = Object.fromEntries((await get(`${API}/legendaryarmory?ids=all`)).data.filter((a) => a.max_count > 1 && legendaries.includes(a.id)).map((a) => [a.id, a.max_count]));
const out = {
  updated: new Date().toISOString(),
  armoryMax,
  sheetIds: [...new Set(Object.values(recipes).flat().flatMap((r) => r.sheet || []))], // recipe sheets in the trees
  sources: { official_recipe_outputs: officialCount, mf_recipes: mf, vendor_offers: vendor },
  legendaries,
  no_recipe: noRecipe, // legendaries with no known recipe (e.g. reward-only): reported, not hidden
  recipes,
  ach,
  achFor,
  earned: acquire.earned || {}, // item id -> { perDay, how }: earned in game, time gated
  extra: acquire.extra || {},
  needs: { ...(acquire.needs || {}), ...Object.fromEntries((curated.recipes || []).flatMap((r) => (r.needs ? r.targets.map((t) => [t, r.needs]) : []))) },
  tradeFor: acquire.tradeFor || {}, // achievement id -> { item id: [[item, count]] }: that collection's own trade price   // item id -> [achievement ids] a vendor wants done before it sells the item   // achievement id -> [[item, count]]: costs besides the collection items
  // Legendaries that share a name (Eikasia, Selachimorpha in three armour weights) get the weight added.
  items: Object.fromEntries([...info].map(([id, v]) => [id, { n: v.weight && legendaries.some((l) => l !== id && info.get(l)?.name === v.name) && legendaries.includes(id) ? `${v.name} (${v.weight})` : v.name, i: v.icon, r: v.rarity }])),
};
// Currency names (wallet ingredients are 'c<id>') so the page can label karma, shards, etc.
for (const c of currencies) out.items[`c${c.id}`] = { n: c.name, i: c.icon };
await mkdir(new URL('../docs/', import.meta.url), { recursive: true });
await writeFile(OUT, JSON.stringify(out));
console.log(JSON.stringify({ ...out.sources, legendaries: legendaries.length, with_tree: legendaries.length - noRecipe.length, tree_items: Object.keys(recipes).length, achievements: Object.keys(ach).length, items_from_achievements: Object.keys(achFor).length, leaves: leaves.length }));
