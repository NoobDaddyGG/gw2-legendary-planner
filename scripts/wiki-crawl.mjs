// One-off audit: fetch GW2 wiki wikitext for every legendary, its precursor/gift pages and the
// collection achievements + collection items they link to. Output audit/wiki.json {title: wikitext}.
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const R = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const A = JSON.parse(await readFile('audit/achievements.json', 'utf8'));
const I = JSON.parse(await readFile('audit/bititems.json', 'utf8'));
const achNames = new Set(A.map((a) => a.name));
const itemNames = new Set([...Object.values(R.items).map((x) => x.n), ...Object.values(I).map((x) => x.name)]);
const pages = {}, redirects = {}, seen = new Set();
let queue = R.legendaries.map((id) => R.items[id]?.n).filter(Boolean);
async function fetchBatch(titles) {
  const url = 'https://wiki.guildwars2.com/api.php?action=query&format=json&prop=revisions&rvprop=content&rvslots=main&redirects=1&titles=' + encodeURIComponent(titles.join('|'));
  for (let i = 0; i < 5; i++) {
    const res = await fetch(url, { headers: UA });
    if (res.ok) return res.json();
    console.log('status', res.status); await sleep(10000 * (i + 1));
  }
  throw new Error('wiki failed');
}
for (let depth = 0; depth < 4 && queue.length; depth++) {
  const todo = [...new Set(queue)].filter((t) => !seen.has(t)); queue = [];
  todo.forEach((t) => seen.add(t));
  console.log('depth', depth, 'titles', todo.length);
  for (let i = 0; i < todo.length; i += 50) {
    const d = await fetchBatch(todo.slice(i, i + 50));
    for (const r of d.query?.redirects || []) redirects[r.from] = r.to;
    for (const p of Object.values(d.query?.pages || {})) {
      const text = p.revisions?.[0]?.slots?.main?.['*'];
      if (!text) continue;
      pages[p.title] = text;
      if (depth >= 3) continue;
      for (const m of text.matchAll(/\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g)) {
        const t = m[1].trim();
        if (achNames.has(t) || itemNames.has(t)) queue.push(t);
      }
      // template params such as {{collection table|...}} or item lists: pick up any known names
      for (const m of text.matchAll(/(?:\||=)\s*([^|{}=\n\[\]]{3,80}?)\s*(?=\||\}\}|\n)/g)) {
        const t = m[1].trim();
        if (achNames.has(t) || itemNames.has(t)) queue.push(t);
      }
    }
    await sleep(2000);
  }
}
await writeFile('audit/wiki.json', JSON.stringify({ pages, redirects }));
console.log('pages', Object.keys(pages).length);
