// One-off audit: fetch GW2 wiki wikitext for every legendary and the pages it links to (gifts,
// precursors, collections, collection items), 4 levels deep. Resumable: state in audit/wiki.json.
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const R = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const A = JSON.parse(await readFile('audit/achievements.json', 'utf8'));
const I = JSON.parse(await readFile('audit/bititems.json', 'utf8'));
const known = new Set([...A.map((a) => a.name), ...Object.values(R.items).map((x) => x.n), ...Object.values(I).map((x) => x.name)]);
const S = JSON.parse(await readFile('audit/wiki.json', 'utf8').catch(() => 'null')) ||
  { pages: {}, redirects: {}, done: [], pending: R.legendaries.map((id) => [R.items[id]?.n, 0]).filter((x) => x[0]) };
const done = new Set(S.done);
const save = () => writeFile('audit/wiki.json', JSON.stringify({ ...S, done: [...done] }));
const t0 = Date.now();
while (S.pending.length && Date.now() - t0 < 115 * 60e3) {
  const batch = [], depthOf = {};
  while (S.pending.length && batch.length < 50) { const [t, d] = S.pending.shift(); if (done.has(t) || t in depthOf) continue; batch.push(t); depthOf[t] = d; }
  if (!batch.length) break;
  const url = 'https://wiki.guildwars2.com/api.php?action=query&format=json&prop=revisions&rvprop=content&rvslots=main&redirects=1&titles=' + encodeURIComponent(batch.join('|'));
  const res = await fetch(url, { headers: UA });
  if (!res.ok) { console.log('status', res.status, 'pending', S.pending.length + batch.length); S.pending.unshift(...batch.map((t) => [t, depthOf[t]])); await save(); await sleep(300000); continue; }
  const d = await res.json();
  batch.forEach((t) => done.add(t));
  const back = {}; for (const r of d.query?.redirects || []) { S.redirects[r.from] = r.to; back[r.to] = r.from; }
  for (const r of d.query?.normalized || []) back[r.to] = back[r.to] || r.from;
  for (const p of Object.values(d.query?.pages || {})) {
    const text = p.revisions?.[0]?.slots?.main?.['*']; if (!text) continue;
    S.pages[p.title] = text;
    const depth = depthOf[back[p.title] || p.title] ?? depthOf[p.title] ?? 3;
    if (depth >= 3) continue;
    const found = new Set();
    for (const m of text.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) found.add(m[1].trim());
    for (const m of text.matchAll(/(?:\||=)\s*([^|{}=\n\[\]]{3,80}?)\s*(?=\||\}\}|\n)/g)) found.add(m[1].trim());
    for (const t of found) if (known.has(t) && !done.has(t)) S.pending.push([t, depth + 1]);
  }
  await save();
  await sleep(8000);
}
await save();
console.log('pages', Object.keys(S.pages).length, 'pending', S.pending.length);
