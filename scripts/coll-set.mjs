// One-off audit: every collection achievement that can gate a legendary, with sub-collections
// (text bits "Complete the X collection") and prerequisites -> audit/collections.json, audit/collitem-names.json
import { readFile, writeFile } from 'node:fs/promises';
const A = JSON.parse(await readFile('audit/achievements.json', 'utf8'));
const C = JSON.parse(await readFile('audit/categories.json', 'utf8'));
const R = JSON.parse(await readFile('docs/recipes.json', 'utf8').catch(() => '{}'));
const cur = JSON.parse(await readFile('data/curated.json', 'utf8'));
const B = JSON.parse(await readFile('audit/bititems.json', 'utf8'));
const byId = new Map(A.map((a) => [a.id, a])), byName = new Map();
for (const a of A) if (!byName.has(a.name)) byName.set(a.name, a);
const TRACKER = /^Legendary .*(Owner|Collector|Armorer)|^Legendary (Weapon|Accessory|Amulet|Ring|Backpack|Armor|Aquabreather|Relics?|Sigil|Rune|Spear)\b/;
const LEGCATS = [114, 118, 125, 173, 316, 441, 453];
const seed = new Set(C.filter((c) => LEGCATS.includes(c.id)).flatMap((c) => c.achievements));
for (const ids of Object.values(R.achFor || {})) for (const id of ids) seed.add(id);
for (const [a] of Object.values(cur.gives)) seed.add(a);
for (const list of Object.values(cur.needs)) for (const a of list) seed.add(a);
const out = {};
const subOf = (a) => (a.bits || []).filter((b) => b.type === 'Text').map((b) => b.text.match(/Complete (?:the )?["“]?(.+?)["”]? (?:collection|achievement)/i)?.[1]).filter((n) => n && byName.has(n)).map((n) => byName.get(n).id);
const add = (id) => {
  const a = byId.get(id);
  if (!a || out[id] || TRACKER.test(a.name)) return;
  out[id] = { n: a.name, pre: a.prerequisites || [], sub: subOf(a), bits: (a.bits || []).map((b) => (b.type === 'Text' ? ['t', b.text] : [b.type[0].toLowerCase(), b.id])), reward: (a.rewards || []).filter((r) => r.type === 'Item').map((r) => [r.id, r.count || 1]), flags: a.flags };
  for (const p of out[id].pre) add(p);
  for (const s of out[id].sub) add(s);
};
for (const id of seed) add(id);
const items = new Set(Object.values(out).flatMap((a) => a.bits.filter((b) => b[0] === 'i').map((b) => b[1])));
const names = [...items].map((id) => B[id]?.name || R.items?.[id]?.n).filter(Boolean);
await writeFile('audit/collections.json', JSON.stringify(out));
await writeFile('audit/collitem-names.json', JSON.stringify([...new Set(names)]));
console.log('collections', Object.keys(out).length, 'bit items', items.size, 'named', names.length);
