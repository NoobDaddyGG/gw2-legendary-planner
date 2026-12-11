// One-off audit: vendor offers that need a skin unlocked first (ascended Triumphant Hero's armor needs the
// exotic's skin; Hobbs re-sells precursor parts only to who has the precursor skin).
// -> docs/skins.json { "<Skin> (skin)": { id: skinId, by: [item ids with that skin] } } for skins named by
// offers of items in the trees.
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const R = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const ask = async (q) => {
  const d = await (await fetch('https://wiki.guildwars2.com/api.php?action=ask&format=json&query=' + encodeURIComponent(q), { headers: UA })).json();
  if (d.error || d.query?.errors || !d.query?.meta) throw new Error('wiki refused: ' + JSON.stringify(d.error || d.query?.errors).slice(0, 200));
  await sleep(2500);
  return Object.entries(d.query.results || {});
};
const skins = new Set();
for (let off = 0; ; off += 500) {
  const rows = await ask(`[[Has requirement::~*(skin)*]]|?Sells item.Has game id=gid|?Has requirement|limit=500|offset=${off}`);
  for (const [, v] of rows) if (v.printouts.gid.some((g) => R.items[g])) for (const r of v.printouts['Has requirement']) if (/\(skin\)$/.test(r.fulltext || r)) skins.add(r.fulltext || r);
  if (rows.length < 500) break;
}
const out = {};
const list = [...skins];
for (let i = 0; i < list.length; i += 10) {
  const b = list.slice(i, i + 10);
  for (const [k, v] of await ask(`[[${b.join('||')}]]|?Has game id|limit=50`)) out[k] = { id: v.printouts['Has game id'][0], by: [] };
  for (const [, v] of await ask(`[[Has skin::${b.join('||')}]]|?Has game id|?Has skin|limit=500`)) {
    const s = v.printouts['Has skin'][0]?.fulltext, id = v.printouts['Has game id'][0];
    if (s && out[s] && id) out[s].by.push(id);
  }
}
await writeFile('docs/skins.json', JSON.stringify(out));
console.log('skins', Object.keys(out).length, 'missing id', Object.values(out).filter((x) => !x.id).length);
