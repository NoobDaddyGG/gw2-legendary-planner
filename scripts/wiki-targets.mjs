// One-off audit: fetch wikitext for the titles in audit/targets.json, slowly. Adds to audit/wiki.json.
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const W = JSON.parse(await readFile('audit/wiki.json', 'utf8'));
let todo = JSON.parse(await readFile('audit/targets.json', 'utf8')).filter((t) => !W.pages[t] && !W.redirects[t]);
const t0 = Date.now();
while (todo.length && Date.now() - t0 < 115 * 60e3) {
  const batch = todo.slice(0, 25);
  const res = await fetch('https://wiki.guildwars2.com/api.php?action=query&format=json&prop=revisions&rvprop=content&rvslots=main&redirects=1&titles=' + encodeURIComponent(batch.join('|')), { headers: UA }).catch(() => null);
  if (!res?.ok) { console.log(new Date().toISOString(), 'status', res?.status, 'left', todo.length); await sleep(15 * 60e3); continue; }
  const d = await res.json();
  for (const r of d.query?.redirects || []) W.redirects[r.from] = r.to;
  for (const p of Object.values(d.query?.pages || {})) { const tx = p.revisions?.[0]?.slots?.main?.['*']; W.pages[p.title] = tx || ''; }
  todo = todo.slice(25);
  await writeFile('audit/wiki.json', JSON.stringify(W));
  await sleep(45000);
}
console.log('left', todo.length, 'pages', Object.keys(W.pages).length);
