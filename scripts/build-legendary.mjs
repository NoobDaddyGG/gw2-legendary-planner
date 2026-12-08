// Daily job: build the recipe trees for every legendary.
// Sources: official API (crafting recipes, legendary list, names) + GW2 wiki (Mystic Forge recipes).
// Writes docs/recipes.json.
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { API, sleep, get, all, names } from '../lib/gw2api.mjs';
import { fromOfficial, fromWiki, addRecipe, closure } from '../lib/recipes.mjs';
import { linkAchievements } from '../lib/achievements.mjs';

const WIKI = 'https://wiki.guildwars2.com/api.php?format=json&action=ask&query=';
// The wiki sometimes refuses automated requests (it blocked GitHub Actions on 8 Dec 2026).
// Then reuse the Mystic Forge recipes from the last good recipes.json.
const OUT = new URL('../docs/recipes.json', import.meta.url);
const prev = JSON.parse(await readFile(OUT, 'utf8').catch(() => '{"recipes":{}}'));
let wikiFresh = true;

async function wikiMysticForge() {
  const rows = [];
  for (let offset = 0; offset < 20000; offset += 200) {
    const q = `[[Has context::Recipe]][[Has recipe source::Mystic forge]]|?Has output game id|?Has output quantity|?Has ingredient with id|limit=200|offset=${offset}`;
    const { data } = await get(WIKI + encodeURIComponent(q), 7);
    const batch = Object.values(data.query?.results || {});
    rows.push(...batch);
    if (!data['query-continue-offset']) break;
    await sleep(3000); // be gentle with the wiki
  }
  return rows;
}

// /v2/legendaryarmory without ids returns a plain list of item ids.
const legendaries = (await get(`${API}/legendaryarmory`)).data.map((x) => (typeof x === 'number' ? x : x.id));
if (legendaries.length < 50) throw new Error(`Only ${legendaries.length} legendaries found`);
const map = new Map();
for (const r of await all('recipes')) addRecipe(map, r.output_item_id, fromOfficial(r));
const officialCount = map.size;
let mf = 0, bad = 0, wikiRows = [];
try { wikiRows = await wikiMysticForge(); } catch (e) {
  wikiFresh = false;
  console.log(`wiki failed (${e.message.slice(0, 40)}), reusing last Mystic Forge recipes`);
  for (const [out, list] of Object.entries(prev.recipes)) for (const r of list) if (r.src === 'mf') { addRecipe(map, Number(out), r); mf++; }
}
for (const row of wikiRows) {
  const x = fromWiki(row);
  if (!x) { bad++; continue; }
  addRecipe(map, x[0], x[1]);
  mf++;
}
const treeIds = ({ recipes, leaves }) => [...new Set([...legendaries, ...Object.keys(recipes).map(Number), ...leaves])].filter((x) => Number.isInteger(x) && x > 0);
let tree = closure(legendaries, map);
const info = await names(treeIds(tree));
const currencies = (await get(`${API}/currencies?ids=all`)).data;
const idByName = new Map([...info].map(([id, v]) => [v.name, id]));
for (const c of currencies) idByName.set(c.name, `c${c.id}`);
// Vendor cost names outside the trees (ids looked up once on the wiki) and wiki/API spelling differences.
const extraNames = JSON.parse(await readFile(new URL('../docs/names.json', import.meta.url), 'utf8'));
for (const [n, id] of Object.entries(extraNames.ids)) if (!idByName.has(n)) idByName.set(n, id);
for (const [a, n] of Object.entries(extraNames.aliases)) if (idByName.has(n)) idByName.set(a, idByName.get(n));

// Vendor offers (karma, spirit shards, coin, ...): wiki snapshot in docs/vendors.json,
// collected in a browser because the wiki refuses Actions. Format: [item, [[qty, [[n, currency]], vendor]]].
let vendor = 0;
for (const [item, offers] of JSON.parse(await readFile(new URL('../docs/vendors.json', import.meta.url), 'utf8'))) {
  for (const [out, cost, who] of offers) {
    const ing = cost.map(([n, c]) => (c === 'Gold' ? ['c1', n * 10000] : [idByName.get(c), n]));
    if (!idByName.has(item) || ing.some(([i]) => i == null)) continue;
    addRecipe(map, idByName.get(item), { src: 'vendor', out, ing, vendor: who });
    vendor++;
  }
}
tree = closure(legendaries, map);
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
const { ach, achFor } = linkAchievements(achList, treeIds(tree));
const bitItems = [...new Set(Object.values(ach).flatMap((a) => a.bits.filter((b) => b[0] === 'i').map((b) => b[1])))].filter((id) => !info.has(id));
for (const [id, v] of await names(bitItems)) info.set(id, v);

const noRecipe = legendaries.filter((id) => !recipes[id]);
const out = {
  updated: new Date().toISOString(),
  sources: { official_recipe_outputs: officialCount, wiki_mf_rows: wikiRows.length, wiki_mf_used: mf, wiki_mf_skipped: bad, vendor_offers: vendor, wiki_fresh: wikiFresh },
  legendaries,
  no_recipe: noRecipe, // legendaries with no known recipe (e.g. reward-only): reported, not hidden
  recipes,
  ach,
  achFor,
  items: Object.fromEntries([...info].map(([id, v]) => [id, { n: v.name, i: v.icon, r: v.rarity }])),
};
// Currency names (wallet ingredients are 'c<id>') so the page can label karma, shards, etc.
for (const c of currencies) out.items[`c${c.id}`] = { n: c.name, i: c.icon };
await mkdir(new URL('../docs/', import.meta.url), { recursive: true });
await writeFile(OUT, JSON.stringify(out));
console.log(JSON.stringify({ ...out.sources, legendaries: legendaries.length, with_tree: legendaries.length - noRecipe.length, tree_items: Object.keys(recipes).length, achievements: Object.keys(ach).length, items_from_achievements: Object.keys(achFor).length, leaves: leaves.length }));
