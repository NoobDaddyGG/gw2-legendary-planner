// One-off audit: wiki vendor offers (SMW) for every leaf item in the legendary trees -> audit/vendor-offers.json
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const L = JSON.parse(await readFile('audit/leaves.json', 'utf8'));
const R = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
// Leaves of the current trees too (items with no recipe), not only the first audit's leaves.
const names = [...new Set([...Object.values(L).map((v) => v.n), ...Object.entries(R.items).filter(([i]) => process.env.ALL || !R.recipes[i]).map(([, v]) => v.n)])];
const out = JSON.parse(await readFile('audit/vendor-offers.json', 'utf8').catch(() => '{}'));
const todo = names.filter((n) => !(n in out));
for (let i = 0; i < todo.length; i += 12) {
  const b = todo.slice(i, i + 12);
  const q = `[[Sells item::${b.join('||')}]]|?Sells item|?Has item cost|?Has item quantity|?Has vendor|?Has requirement|limit=500`;
  const res = await fetch('https://wiki.guildwars2.com/api.php?action=ask&format=json&query=' + encodeURIComponent(q), { headers: UA }).catch(() => null);
  if (!res?.ok) { console.log('status', res?.status, 'at', i); break; }
  const d = await res.json();
  for (const n of b) out[n] = [];
  for (const [k, r] of Object.entries(d.query?.results || {})) {
    const p = r.printouts, item = p['Sells item']?.[0]?.fulltext;
    if (!item || !out[item]) continue;
    out[item].push({ vendor: p['Has vendor']?.[0]?.fulltext || k, qty: p['Has item quantity']?.[0] || 1,
      cost: (p['Has item cost'] || []).map((c) => [Number(c['Has item value']?.item?.[0]), c['Has item currency']?.item?.[0]]),
      req: (p['Has requirement'] || []).map((x) => x.fulltext || x).join('; ') });
  }
  await writeFile('audit/vendor-offers.json', JSON.stringify(out));
  await sleep(8000);
}
console.log('done', Object.keys(out).length, '/', names.length, 'with offers', Object.values(out).filter((v) => v.length).length);
