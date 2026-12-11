// Local QA: rank every legendary for an empty account and print what the page would show.
// node scripts/verify.mjs [name filter]   (prices cached in audit/prices.json for repeatable runs)
import { readFile, writeFile } from 'node:fs/promises';
import { rankAll, fetchPrices } from '../docs/rank.js';
const data = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
let prices;
try { prices = new Map(JSON.parse(await readFile('audit/prices.json', 'utf8'))); }
catch { prices = await fetchPrices(data); await writeFile('audit/prices.json', JSON.stringify([...prices])); }
const rows = rankAll(data, new Map(), new Set(), prices, null);
const f = process.argv[2]?.toLowerCase();
const n = (id) => data.items[id]?.n || id;
const g = (c) => `${Math.round(c / 10000).toLocaleString()}g`;
if (!f) {
  for (const r of rows) console.log([r.name, `days ${r.days}`, g(r.gold), `colls ${r.collections.flatMap((c) => c.chain).length}`, `unknown ${r.unknown}`, r.blockers.filter((b) => b.days === null).map((b) => n(b.id)).join(', ')].join(' | '));
  console.log('legendaries', rows.length, 'with unknown', rows.filter((r) => r.unknown).length);
} else for (const r of rows.filter((x) => x.name.toLowerCase().includes(f))) {
  console.log(`\n=== ${r.name}: ${r.days} days, ${g(r.gold)}`);
  const seen = new Set();
  for (const c of r.collections) for (const a of c.chain) if (!seen.has(a.id)) { seen.add(a.id); console.log('  collection', data.ach[a.id].n, `(0/${a.max})`); }
  for (const b of r.blockers) console.log('  gate', b.need, n(b.id), b.days, '-', b.why);
  for (const c of r.currencies) console.log('  currency', c.need, n(c.id));
  const tot = new Map();
  for (const [i, k] of r.plan.missing) tot.set(n(i), k);
  console.log('  missing:', [...tot].sort((a, b) => b[1] - a[1]).map(([a, b]) => `${b} ${a}`).join('; '));
}
if (process.argv[3] === 'tree') {
  const r = rows.find((x) => x.name.toLowerCase() === f);
  const show = (nd, d = 0) => { if (d > 6) return; console.log('  '.repeat(d) + `${nd.need} ${n(nd.id)} [${nd.how}${nd.vendor ? ': ' + nd.vendor : ''}]`); for (const k of nd.kids) show(k, d + 1); };
  show(r.plan.tree); for (const t of r.plan.extraTree || []) show(t, 1);
}
