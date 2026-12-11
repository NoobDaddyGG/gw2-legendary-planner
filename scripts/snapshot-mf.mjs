// Snapshot every Mystic Forge recipe from the wiki (SMW) into docs/mf.json, so the daily build
// never needs the wiki (it blocks GitHub Actions). Run locally: node scripts/snapshot-mf.mjs
import { writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
import { fromWiki } from '../lib/recipes.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const rows = [];
for (let offset = 0; offset < 30000; offset += 200) {
  const q = `[[Has context::Recipe]][[Has recipe source::Mystic forge]]|?Has output game id|?Has output quantity|?Has ingredient with id|?Is historical|?Has availability|limit=200|offset=${offset}`;
  const res = await fetch('https://wiki.guildwars2.com/api.php?format=json&action=ask&query=' + encodeURIComponent(q), { headers: UA });
  if (!res.ok) throw new Error(`wiki ${res.status} at ${offset}`);
  const d = await res.json();
  rows.push(...Object.values(d.query?.results || {}));
  if (!d['query-continue-offset']) break;
  await sleep(4000);
}
// Items the wiki marks as discontinued (e.g. Slumbering Conflux): recipes that use or make them are history.
const gone = new Set();
for (let offset = 0; offset < 50000; offset += 500) {
  const q = `[[Has availability::Discontinued]]|?Has game id|limit=500|offset=${offset}`;
  const res = await fetch('https://wiki.guildwars2.com/api.php?format=json&action=ask&query=' + encodeURIComponent(q), { headers: UA });
  if (!res.ok) throw new Error(`wiki ${res.status} discontinued ${offset}`);
  const d = await res.json();
  for (const r of Object.values(d.query?.results || {})) for (const id of r.printouts['Has game id'] || []) gone.add(Number(id));
  if (!d['query-continue-offset']) break;
  await sleep(4000);
}
const out = []; let hist = 0, bad = 0;
for (const row of rows) {
  const p = row.printouts;
  if (p['Is historical']?.[0] === 't' || p['Is historical']?.[0] === true || /historical/i.test(String(p['Has availability']?.[0] || ''))) { hist++; continue; }
  const x = fromWiki(row); if (!x) { bad++; continue; }
  if (gone.has(Number(x[0])) || x[1].ing.some(([i]) => gone.has(Number(i)))) { hist++; continue; }
  out.push(x);
}
await writeFile('docs/mf.json', JSON.stringify(out));
console.log('rows', rows.length, 'kept', out.length, 'historical', hist, 'discontinued items', gone.size, 'incomplete', bad);
