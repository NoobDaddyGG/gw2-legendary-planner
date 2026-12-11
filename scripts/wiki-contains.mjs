// One-off audit: which containers hold each account-bound leaf (SMW "Contains item") -> audit/containers.json
import { readFile, writeFile } from 'node:fs/promises';
import { sleep } from '../lib/gw2api.mjs';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const L = JSON.parse(await readFile('audit/leaves.json', 'utf8'));
const names = [...new Set(Object.values(L).filter((v) => v.flags.some((f) => ['AccountBound', 'SoulbindOnAcquire', 'NoSell'].includes(f))).map((v) => v.n))];
const out = {};
for (let i = 0; i < names.length; i += 12) {
  const b = names.slice(i, i + 12);
  const q = `[[Contains item::${b.join('||')}]]|?Contains item|limit=500`;
  const res = await fetch('https://wiki.guildwars2.com/api.php?action=ask&format=json&query=' + encodeURIComponent(q), { headers: UA }).catch(() => null);
  if (!res?.ok) { console.log('status', res?.status, 'at', i); break; }
  const d = await res.json();
  for (const [k, r] of Object.entries(d.query?.results || {})) {
    const item = r.printouts['Contains item']?.[0]?.fulltext; if (!item) continue;
    (out[item] ||= []).push(k.split('#')[0]);
  }
  await sleep(8000);
}
await writeFile('audit/containers.json', JSON.stringify(out));
console.log('items with containers', Object.keys(out).length, '/', names.length);
