// audit/vendor-offers-id.json (wiki SMW by item id) -> docs/vendors-id.json [[id, [[qty, cost, vendor, rebuy, req]]]].
// Same filters as make-vendors.mjs. Re-buy offers (sold again after the collection that gives the item)
// keep the collection name; other requirements are kept as text for the guide.
import { readFile, writeFile } from 'node:fs/promises';
const BAD_VENDOR = /\/\s*historical|\(historical\)|Gem Store|Choice Chest|Bulk Exchange|Battle Historian/i;
const BAD_COST = /Choice Chest|WvW Tournament Claim Ticket|^Gem$|Renown Chest/;
// audit/vendor-offers-id2.json: a later pull for ids added since (recipe sheets, skin unlock items).
const smw = { ...JSON.parse(await readFile('audit/vendor-offers-id2.json', 'utf8').catch(() => '{}')), ...JSON.parse(await readFile('audit/vendor-offers-id.json', 'utf8')) };
const A = JSON.parse(await readFile('audit/achievements.json', 'utf8'));
const rewardsOf = new Map(A.map((a) => [a.name, new Set((a.rewards || []).filter((r) => r.type === 'Item').map((r) => r.id))]));
const out = [];
let n = 0, dropped = 0;
for (const [id, offers] of Object.entries(smw)) {
  const seen = new Set(), keep = [];
  for (const o of offers) {
    if (!o.cost.length || o.cost.some(([v, c]) => !c || !Number.isFinite(v))) continue;
    if (BAD_VENDOR.test(o.vendor) || o.cost.some(([, c]) => BAD_COST.test(c))) { dropped++; continue; }
    const reqs = o.req ? o.req.split('; ') : [];
    const rb = reqs.find((r) => rewardsOf.get(r)?.has(Number(id))) || '';
    const req = reqs.filter((r) => r !== rb).join('; ');
    const k = o.qty + JSON.stringify(o.cost) + rb + req;
    if (seen.has(k)) continue;
    seen.add(k);
    keep.push([o.qty, o.cost, o.vendor, rb, req]);
  }
  if (keep.length) { out.push([Number(id), keep]); n += keep.length; }
}
await writeFile('docs/vendors-id.json', JSON.stringify(out));
console.log('items', out.length, 'offers', n, 'dropped', dropped);
