// One-off audit: where a collection page's wiki "Materials cost" table lists more of an item than the
// collection items cost in our data, keep the difference as an extra cost -> data/wiki-extras.json.
// Compared at the wiki's level (crafted parts count as themselves; NPC trades are opened up).
import { readFile, writeFile } from 'node:fs/promises';
import { plan } from '../docs/planner.js';
import { chainCost } from '../docs/rank.js';
const data = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const W = JSON.parse(await readFile('audit/wiki.json', 'utf8'));
const name = (i) => data.items[i]?.n || i;
const out = {};
for (const [id, a] of Object.entries(data.ach)) {
  const m = (W.pages[a.n] || '').match(/\{\{base ingredients lookup\|([\s\S]*?)\}\}/);
  if (!m || !a.sub) continue;
  const wiki = m[1].split('\n').filter((r) => r.includes(';')).map((r) => { const [n, x] = r.split(';'); return [x.trim(), Number(n.replace(/[~,\s]/g, ''))]; });
  // Our cost without the previous run's wiki extras.
  const d2 = { ...data, extra: {} };
  const cost = chainCost(d2, [Number(id)], null, new Map());
  const recipes = { ...data.recipes, goal: [{ src: 'goal', out: 1, ing: [...cost] }] };
  const p = plan('goal', recipes, new Map(), undefined, null, { earned: data.earned });
  const ours = new Map(), deep = new Set();
  const put = (n, k) => ours.set(n, (ours.get(n) || 0) + k);
  const all = (n) => { deep.add(name(n.id)); n.kids.forEach(all); };
  const walk = (n, viaVendor = false) => {
    all(n);
    if (n.kids.length && (n.how === 'goal' || (n.how === 'vendor' && / \(trade\)$/.test(n.vendor || '')))) n.kids.forEach((k) => walk(k));
    else if (n.how === 'vendor' && !viaVendor) { n.kids.forEach((k) => walk(k, true)); for (const st of p.steps) if (st.id === n.id && st.ing) for (const [i, c] of st.ing) if (typeof i === 'string') put(name(i), c * st.crafts); }
    else put(name(n.id), n.need);
  };
  walk(p.tree);
  const sing = (n) => (ours.has(n) || deep.has(n) ? n : ours.has(n.replace(/s$/, '')) || deep.has(n.replace(/s$/, '')) ? n.replace(/s$/, '') : n);
  // Add only what we under-count at the same level, or what our data doesn't have at all. An item that
  // only shows up deeper in our tree (the wiki listed ores where we list crafted parts) is not added.
  const add = wiki.map(([n, k]) => [sing(n), k]).filter(([n]) => ours.has(n) || !deep.has(n)).map(([n, k]) => [n, k - (ours.get(n) || 0)]).filter(([, k]) => k > 0);
  if (add.length) out[a.n] = add;
}
await writeFile('data/wiki-extras.json', JSON.stringify(out, null, 1));
console.log(Object.entries(out).map(([n, l]) => `${n}: ${l.map(([x, k]) => `${k} ${x}`).join(', ')}`).join('\n'));
