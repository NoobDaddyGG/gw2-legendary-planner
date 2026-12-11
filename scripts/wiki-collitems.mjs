// One-off audit: names for collection items the API hides (SMW Has game id), then vendor offers
// for every collection item name -> audit/bititems.json (names) and audit/vendor-offers.json (offers).
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const ask = async (q) => {
  const res = await fetch('https://wiki.guildwars2.com/api.php?action=ask&format=json&query=' + encodeURIComponent(q), { headers: UA }).catch(() => null);
  if (!res?.ok) throw new Error('status ' + res?.status);
  return Object.entries((await res.json()).query?.results || {});
};
const C = JSON.parse(await readFile('audit/collections.json', 'utf8'));
const B = JSON.parse(await readFile('audit/bititems.json', 'utf8'));
const ids = [...new Set(Object.values(C).flatMap((a) => a.bits.filter((b) => b[0] === 'i').map((b) => b[1])))];
const miss = ids.filter((id) => !B[id]);
for (let i = 0; i < miss.length; i += 12) {
  const b = miss.slice(i, i + 12);
  for (const [page, r] of await ask(`[[Has game id::${b.join('||')}]][[Has context::Item]]|?Has game id|limit=100`)) {
    for (const g of r.printouts['Has game id'] || []) if (b.includes(g) && !B[g]) B[g] = { name: page.split('#')[0], wiki: true };
  }
  await writeFile('audit/bititems.json', JSON.stringify(B));
  await sleep(6000);
}
console.log('names', ids.filter((id) => B[id]).length, '/', ids.length);
const names = [...new Set(ids.map((id) => B[id]?.name).filter(Boolean))];
const out = JSON.parse(await readFile('audit/vendor-offers.json', 'utf8').catch(() => '{}'));
const todo = names.filter((n) => !(n in out));
for (let i = 0; i < todo.length; i += 12) {
  const b = todo.slice(i, i + 12);
  const rows = await ask(`[[Sells item::${b.join('||')}]]|?Sells item|?Has item cost|?Has item quantity|?Has vendor|?Has requirement|limit=500`);
  for (const n of b) out[n] = [];
  for (const [k, r] of rows) {
    const p = r.printouts, item = p['Sells item']?.[0]?.fulltext;
    if (!item || !out[item]) continue;
    out[item].push({ vendor: p['Has vendor']?.[0]?.fulltext || k, qty: p['Has item quantity']?.[0] || 1,
      cost: (p['Has item cost'] || []).map((c) => [Number(c['Has item value']?.item?.[0]), c['Has item currency']?.item?.[0]]),
      req: (p['Has requirement'] || []).map((x) => x.fulltext || x).join('; ') });
  }
  await writeFile('audit/vendor-offers.json', JSON.stringify(out));
  await sleep(6000);
}
console.log('vendors done', todo.length, 'queried; with offers', names.filter((n) => out[n]?.length).length, '/', names.length);
