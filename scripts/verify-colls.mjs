// Local QA: compare each collection's material cost (our data) with the wiki's own
// "Materials cost" table ({{base ingredients lookup}}) on the collection page.
import { readFile } from 'node:fs/promises';
import { plan } from '../docs/planner.js';
import { chainCost } from '../docs/rank.js';
const data = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const W = JSON.parse(await readFile('audit/wiki.json', 'utf8'));
const prices = new Map(JSON.parse(await readFile('audit/prices.json', 'utf8')));
const name = (i) => data.items[i]?.n || i;
let ok = 0, bad = 0;
for (const [id, a] of Object.entries(data.ach)) {
  const m = (W.pages[a.n] || '').match(/\{\{base ingredients lookup\|([\s\S]*?)\}\}/);
  if (!m || !a.sub) continue;
  const wiki = new Map(m[1].split('\n').map((s) => s.trim()).filter((r) => r.includes(';')).map((r) => { const [n, x] = r.split(';'); return [x.trim(), Number(n.replace(/[~,]/g, ''))]; }));
  const cost = chainCost(data, [Number(id)], null, new Map());
  const idOf = new Map(Object.entries(data.items).map(([k, v]) => [v.n, /^\d+$/.test(k) ? Number(k) : k]));
  const unknown = [...wiki.keys()].filter((n) => !idOf.has(n));
  // Expand both sides to raw materials with the same recipes, so the wiki's mixed levels
  // (sometimes crafted parts, sometimes ores) compare like for like. Coin/karma etc. are ignored.
  const raw = (list) => {
    const recipes = { ...data.recipes, goal: [{ src: 'goal', out: 1, ing: list }] };
    const p = plan('goal', recipes, new Map(), undefined, null, { earned: data.earned });
    return new Map([...p.missing].filter(([i]) => typeof i === 'number').map(([i, k]) => [name(i), k]));
  };
  const ours = raw([...cost]);
  const theirs = raw([...wiki].filter(([n]) => idOf.has(n)).map(([n, k]) => [idOf.get(n), k]));
  const diffs = [];
  for (const n of new Set([...theirs.keys(), ...ours.keys()])) {
    const k = theirs.get(n) || 0, o = ours.get(n) || 0;
    if (k && Math.abs(o - k) > Math.max(1, k * 0.02)) diffs.push(`${n}: wiki ${k}, ours ${o}`);
  }
  if (unknown.length) diffs.push(`(names not in our data: ${unknown.join(', ')})`);
  if (diffs.length) { bad++; console.log(`✗ ${a.n}\n   ${diffs.join('\n   ')}`); } else ok++;
}
console.log('match', ok, 'differ', bad);
