// One-off audit: fetch wiki pages 50 at a time (MediaWiki query API) for collection items with no
// known source, so their "Trade N X to an NPC" costs can be read -> audit/wiki.json
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const d = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const B = JSON.parse(await readFile('audit/bititems.json', 'utf8'));
const W = JSON.parse(await readFile('audit/wiki.json', 'utf8'));
const give = new Set();
for (const a of Object.values(d.ach)) if (a.sub) for (const [i] of a.reward) give.add(i);
const names = new Set();
for (const a of Object.values(d.ach)) if (a.sub) for (const b of a.bits) if (b[0] === 'i' && !d.recipes[b[1]] && !give.has(b[1])) names.add(B[b[1]]?.name || d.items[b[1]]?.n);
const todo = [...names].filter((n) => n && !W.pages[n]);
W.redirects ||= {};
for (let i = 0; i < todo.length; i += 25) {
  const b = todo.slice(i, i + 25);
  const body = new URLSearchParams({ action: 'query', format: 'json', prop: 'revisions', rvprop: 'content', rvslots: 'main', redirects: '1', titles: b.join('|') });
  const res = await fetch('https://wiki.guildwars2.com/api.php', { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!res.ok) { console.log('status', res.status, 'at', i); break; }
  const q = (await res.json()).query || {};
  for (const r of q.redirects || []) W.redirects[r.from] = r.to;
  for (const p of Object.values(q.pages || {})) if (p.revisions) W.pages[p.title] = p.revisions[0].slots.main['*'];
  await writeFile('audit/wiki.json', JSON.stringify(W));
  await sleep(4000);
}
console.log('asked', todo.length, 'now have', todo.filter((n) => W.pages[n] || W.pages[W.redirects[n]]).length);
