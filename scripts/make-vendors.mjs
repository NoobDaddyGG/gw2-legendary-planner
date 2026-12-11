// Merge wiki vendor offers (audit/vendor-offers.json, SMW) into docs/vendors.json and drop offers
// nobody can use today: historical vendors, Gem Store, choice-chest exchanges, 2014 tournament tickets.
import { readFile, writeFile } from 'node:fs/promises';
const BAD_VENDOR = /\/\s*historical|\(historical\)|Gem Store|Choice Chest|Bulk Exchange|Battle Historian/i;
const BAD_COST = /Choice Chest|WvW Tournament Claim Ticket|^Gem$|Renown Chest/;
const cur = JSON.parse(await readFile(process.argv[2] || 'docs/vendors.json', 'utf8'));
const smw = JSON.parse(await readFile('audit/vendor-offers.json', 'utf8'));
const map = new Map(cur.map(([n, o]) => [n, o]));
// Re-buy offers: a vendor that sells a collection's reward again only after that collection is done
// (Grandmaster Craftsman Hobbs). The first copy still comes from the collection, so drop them.
const A = JSON.parse(await readFile('audit/achievements.json', 'utf8'));
const R = JSON.parse(await readFile('docs/recipes.json', 'utf8'));
const idsOf = new Map();
for (const [i, v] of Object.entries(R.items)) (idsOf.get(v.n) || idsOf.set(v.n, []).get(v.n)).push(Number(i));
const rewardsOf = new Map(A.map((a) => [a.name, new Set((a.rewards || []).filter((r) => r.type === 'Item').map((r) => r.id))]));
const rebuy = (item, req) => req.split('; ').some((n) => (idsOf.get(item) || []).some((i) => rewardsOf.get(n)?.has(i)));
let rebuys = 0;
for (const [item, offers] of Object.entries(smw)) for (const o of offers) {
  // Kept, but marked with the collection: only usable once that collection is done (planner rule).
  const rb = o.req ? o.req.split('; ').find((n) => (idsOf.get(item) || []).some((i) => rewardsOf.get(n)?.has(i))) : null;
  if (rb) rebuys++;
  if (!o.cost.length || o.cost.some(([v, c]) => !c || !Number.isFinite(v))) continue;
  (map.get(item) || map.set(item, []).get(item)).push(rb ? [o.qty, o.cost, o.vendor, rb] : [o.qty, o.cost, o.vendor]);
}
let dropped = 0; const out = [];
for (const [item, offers] of map) {
  const seen = new Set(), keep = [];
  for (const [q, cost, v, rb] of offers) {
    if (BAD_VENDOR.test(v) || cost.some(([, c]) => BAD_COST.test(c))) { dropped++; continue; }
    const k = q + JSON.stringify(cost) + (rb || ''); if (seen.has(k)) continue; seen.add(k); keep.push(rb ? [q, cost, v, rb] : [q, cost, v]);
  }
  if (keep.length) out.push([item, keep]);
}
await writeFile('docs/vendors.json', JSON.stringify(out));
console.log('items', out.length, 'dropped offers', dropped, 're-buy offers (kept, gated)', rebuys);
