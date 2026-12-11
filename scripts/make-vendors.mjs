// Merge wiki vendor offers (audit/vendor-offers.json, SMW) into docs/vendors.json and drop offers
// nobody can use today: historical vendors, Gem Store, choice-chest exchanges, 2014 tournament tickets.
import { readFile, writeFile } from 'node:fs/promises';
const BAD_VENDOR = /\/\s*historical|\(historical\)|Gem Store|Choice Chest|Bulk Exchange|Battle Historian/i;
const BAD_COST = /Choice Chest|WvW Tournament Claim Ticket|^Gem$|Renown Chest/;
const cur = JSON.parse(await readFile(process.argv[2] || 'docs/vendors.json', 'utf8'));
const smw = JSON.parse(await readFile('audit/vendor-offers.json', 'utf8'));
const map = new Map(cur.map(([n, o]) => [n, o]));
for (const [item, offers] of Object.entries(smw)) for (const o of offers) {
  if (!o.cost.length || o.cost.some(([v, c]) => !c || !Number.isFinite(v))) continue;
  (map.get(item) || map.set(item, []).get(item)).push([o.qty, o.cost, o.vendor]);
}
let dropped = 0; const out = [];
for (const [item, offers] of map) {
  const seen = new Set(), keep = [];
  for (const [q, cost, v] of offers) {
    if (BAD_VENDOR.test(v) || cost.some(([, c]) => BAD_COST.test(c))) { dropped++; continue; }
    const k = q + JSON.stringify(cost); if (seen.has(k)) continue; seen.add(k); keep.push([q, cost, v]);
  }
  if (keep.length) out.push([item, keep]);
}
await writeFile('docs/vendors.json', JSON.stringify(out));
console.log('items', out.length, 'dropped offers', dropped);
