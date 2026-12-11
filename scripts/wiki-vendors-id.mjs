// Wiki vendor offers (SMW) by item id for every item in the trees -> audit/vendor-offers-id.json.
// Name queries miss items sold under a variant anchor ("Triumphant Hero's Raiment#item2": exotic,
// ascended and legendary share a name), so ask by game id.
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const R = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
// Only where a name query can miss: names shared by several ids (variants), and items with no way
// to get them in the trees yet. ALL=1 asks for every id.
const cnt = new Map(); for (const v of Object.values(R.items)) cnt.set(v.n, (cnt.get(v.n) || 0) + 1);
const ids = Object.keys(R.items).filter((i) => /^\d+$/.test(i) && (process.env.ALL || cnt.get(R.items[i].n) > 1 || !R.recipes[i])).map(Number);
const out = JSON.parse(await readFile('audit/vendor-offers-id.json', 'utf8').catch(() => '{}'));
const todo = ids.filter((i) => !(i in out));
// Batches of at most 10 ids: the wiki refuses larger chained queries (and then answers with no results).
const queue = [];
for (let i = 0; i < todo.length; i += 10) queue.push(todo.slice(i, i + 10));
let asked = 0;
while (queue.length) {
  const b = queue.shift();
  const q = `[[Sells item.Has game id::${b.join('||')}]]|?Sells item.Has game id=gid|?Has item cost|?Has item quantity|?Has vendor|?Has requirement|limit=500`;
  const res = await fetch('https://wiki.guildwars2.com/api.php?action=ask&format=json&query=' + encodeURIComponent(q), { headers: UA }).catch(() => null);
  if (!res?.ok) { console.log('status', res?.status, 'left', queue.length); break; }
  const d = await res.json();
  if (d.error || d.query?.errors || !d.query?.meta) { console.log('query refused', JSON.stringify(d.error || d.query?.errors).slice(0, 200)); break; }
  const rows = Object.entries(d.query.results || {});
  // A full page means offers were cut off: ask again one id at a time.
  if (rows.length >= 500 && b.length > 1) { queue.unshift(...b.map((x) => [x])); continue; }
  if (rows.length >= 500) console.log('over 500 offers for', b[0]);
  const got = {};
  for (const [k, r] of rows) {
    const p = r.printouts;
    for (const g of p.gid || []) (got[g] ||= []).push({ vendor: p['Has vendor']?.[0]?.fulltext || k.split('#')[0], qty: p['Has item quantity']?.[0] || 1,
      cost: (p['Has item cost'] || []).map((c) => [Number(c['Has item value']?.item?.[0]), c['Has item currency']?.item?.[0]]),
      req: (p['Has requirement'] || []).map((x) => x.fulltext || x).join('; ') });
  }
  for (const g of b) out[g] = got[g] || [];
  await writeFile('audit/vendor-offers-id.json', JSON.stringify(out));
  if (++asked % 25 === 0) console.log(asked, 'queries, left', queue.length);
  await sleep(2500);
}
console.log('done', Object.keys(out).length, '/', ids.length, 'with offers', Object.values(out).filter((v) => v.length).length);
