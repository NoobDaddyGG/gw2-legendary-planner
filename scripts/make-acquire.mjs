// Builds docs/acquire.json from the audit snapshots (run by hand; the wiki refuses GitHub Actions):
//  coll:  collection achievements that can gate a legendary, with sub-collections, prerequisites and
//         the wiki's how-to text for each row
//  roots: collection items that cost materials (the daily build adds their recipes)
//  extra: hand-checked extra costs of a collection that are not collection items (data/curated.json)
//  gives, needs, earned, currencies: hand-checked data/curated.json, resolved to ids
import { readFile, writeFile } from 'node:fs/promises';
const J = async (f) => JSON.parse(await readFile(f, 'utf8'));
const C = await J('audit/collections.json'), W = await J('audit/wiki.json'), B = await J('audit/bititems.json');
const R = await J('docs/recipes.json'), cur = await J('data/curated.json');
const page = (n) => W.pages[n] ?? W.pages[W.redirects?.[n]] ?? '';

// Wiki markup -> plain text.
export const plain = (s) => s
  .replace(/\{\{(?:item icon|achievement|waypoint|poi|vista|hero point|map icon|effect|skill icon|trait icon)\|([^}|]+)[^}]*\}\}/gi, '$1')
  .replace(/\{\{(gold|silver|copper|karma|spirit shard|coin)\}\}/gi, ' $1')
  .replace(/\{\{[^{}]*\}\}/g, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
  .replace(/<br\s*\/?>|<\/br>/gi, ' ').replace(/<[^>]+>/g, '').replace(/'''?/g, '').replace(/\s+/g, ' ').trim();

// {{collection table row|Item|how}} or {{collection table row|Item|notes=how}} -> Map(itemName -> how)
function rows(text) {
  const out = new Map();
  for (const m of text.matchAll(/\{\{collection table\s+row\s*\|([\s\S]*?)\}\}\s*(?=\{\{collection table|\|\}|$|\n[^{])/gi)) {
    const parts = m[1].split(/\|(?![^[]*\]\])(?![^{]*\}\})/).map((x) => x.trim());
    const name = parts[0];
    const how = parts.slice(1).filter((p) => !/^class\s*=/.test(p)).map((p) => p.replace(/^(notes|col\d)\s*=\s*/, '')).join(' ');
    if (name) out.set(plain(name).toLowerCase(), plain(how));
  }
  return out;
}

const coll = {}, roots = new Set();
let howFound = 0, itemBits = 0;
for (const [id, a] of Object.entries(C)) {
  const r = rows(page(a.n));
  const how = {};
  a.bits.forEach((b, i) => {
    if (b[0] !== 'i') return;
    itemBits++;
    roots.add(b[1]);
    const h = r.get(String(B[b[1]]?.name || '').toLowerCase());
    if (h) { how[i] = h; howFound++; }
  });
  coll[id] = { n: a.n, pre: a.pre, sub: a.sub, bits: a.bits, reward: a.reward, how, ...(a.leg ? { leg: 1 } : {}) };
}
const idOfName = new Map();
for (const [id, v] of Object.entries(R.items)) idOfName.set(v.n, /^\d+$/.test(id) ? Number(id) : id);
for (const [id, v] of Object.entries(B)) if (!idOfName.has(v.name)) idOfName.set(v.name, Number(id));
const N = await J('docs/names.json');
for (const [n, id] of Object.entries(await J('audit/outnames.json'))) if (!idOfName.has(n)) idOfName.set(n, id); // every craftable item
for (const [n, id] of Object.entries(N.ids)) if (!idOfName.has(n)) idOfName.set(n, id);
const achByName = new Map(Object.entries(coll).map(([id, a]) => [a.n, Number(id)]));
const need = (n, what) => { if (!idOfName.has(n)) throw new Error(`${what}: unknown name ${n}`); return idOfName.get(n); };

const extra = {};
// Wiki "Materials cost" tables where they list more than the collection items cost us (e.g. Aurora,
// Vision I): data/wiki-extras.json, made by scripts/wiki-extras.mjs. Hand-checked extras add to them.
const wx = await J('data/wiki-extras.json').catch(() => ({}));
for (const [ach, list] of [...Object.entries(wx), ...Object.entries(cur.extra || {})]) {
  const aid = achByName.get(ach);
  if (!aid) throw new Error(`extra: unknown collection ${ach}`);
  const miss = list.filter(([n]) => !idOfName.has(n)).map(([n]) => n);
  if (miss.length) { console.log(`extra for ${ach}: unknown names (skipped):`, miss.join(' | ')); }
  extra[aid] = [...(extra[aid] || []), ...list.filter(([n]) => idOfName.has(n)).map(([n, c]) => [idOfName.get(n), c])];
  for (const [i] of extra[aid]) if (typeof i === 'number') roots.add(i);
}
const gives = {}, needs = {};
for (const [n, [a, k]] of Object.entries(cur.gives)) { if (!coll[a]) throw new Error(`gives: ${a}`); gives[need(n, 'gives')] = [a, k]; }
for (const [n, list] of Object.entries(cur.needs)) { for (const a of list) if (!coll[a]) throw new Error(`needs: ${a}`); needs[need(n, 'needs')] = list; }

// earned/currency gates: exact names, or "Prefix *" patterns, matched against every known item name.
const match = (pat, n) => (pat.endsWith('*') ? n.startsWith(pat.slice(0, -1)) : n === pat);
const earned = {};
const legSet = new Set(R.legendaries);
const allItems = [...Object.entries(R.items).map(([id, v]) => [id, v.n]), ...Object.entries(B).map(([id, v]) => [id, v.name])];
for (const [pat, v] of Object.entries({ ...cur.earned, ...cur.currencies })) {
  let hits = 0;
  // Several items can share a name (the ascended Triumphant Hero's Raiment and the legendary one): all
  // non-legendary items with the name count.
  for (const [id, it] of allItems) if (match(pat, it) && !legSet.has(Number(id))) { earned[/^\d+$/.test(id) ? Number(id) : id] = { perDay: v.perDay, how: v.how || v.why }; hits++; }
  if (!hits) console.log('no item for earned pattern', pat);
}
// Collection items you get by trading items to an NPC ("Trade 250 Basic Mithril Swords to a Master
// Weaponsmith"): read from the item's wiki page -> trades[itemId] = { npc, ing: [[id, n]] }.
const trades = {}, tradeFor = {}, tradeMissing = new Set();
const giveSet = new Set(Object.values(coll).flatMap((a) => a.reward.map(([i]) => i)));
for (const id of roots) {
  if ((R.recipes[id] || []).some((r) => !/ \(trade\)$/.test(r.vendor || '')) || giveSet.has(id)) continue; // (trade) recipes came from here last run
  const t = page(B[id]?.name || R.items[id]?.n);
  const i = t.search(/==\s*Acquisition/);
  if (i < 0) continue;
  const sec = t.slice(i + 5).split(/\n==[^=]/)[0];
  if (!/\b(trade|give|exchange|turn in|bring)\b/i.test(sec)) continue;
  const ing = [], forColl = {};
  for (const line of sec.split('\n')) {
    // "For The Dreamer, trade 250 X ... / For Chuka and Champawat, trade 175 X": one line per collection.
    const f = line.match(/^\*\s*For ([^,]+),/);
    if (f) {
      const l = [];
      for (const m of line.matchAll(/(\d[\d,]*)\s*\{\{item icon\|([^}|]+)[^}]*\}\}/gi)) if (idOfName.has(m[2].trim())) l.push([idOfName.get(m[2].trim()), Number(m[1].replace(/,/g, ''))]);
      if (l.length) forColl[f[1].trim()] = l;
      continue;
    }
    for (const m of line.matchAll(/(\d[\d,]*)\s*\{\{item icon\|([^}|]+)[^}]*\}\}|\{\{item icon\|([^}|]+)[^}]*\}\}s?\s*\((\d[\d,]*)\)/gi)) {
      const n = (m[2] || m[3]).trim(), k = Number((m[1] || m[4]).replace(/,/g, ''));
      if (!idOfName.has(n)) { tradeMissing.add(n); continue; }
      ing.push([idOfName.get(n), k]);
    }
  }
  const npc = sec.match(/to (?:a |any )?\[\[(?:[^\]|]*\|)?([^\]]+)\]\]|to (?:a |any )?(Master [A-Z][a-z]+)/);
  const who = (npc?.[1] || npc?.[2] || 'an NPC').replace(/#.*$/, '');
  if (Object.keys(forColl).length) {
    // Per collection: tradeFor[achId][itemId] = ing (the collection's own price); the recipe uses the largest.
    for (const [cn, l] of Object.entries(forColl)) for (const [aid, a] of Object.entries(coll)) if (a.n.startsWith(cn) && a.bits.some((b) => b[1] === id)) ((tradeFor[aid] ||= {})[id] = l);
    trades[id] = { npc: who, ing: Object.values(forColl).sort((x, y) => y[0][1] - x[0][1])[0] };
  } else if (ing.length) trades[id] = { npc: who, ing };
}
if (tradeMissing.size) console.log('trade items with unknown ids:', [...tradeMissing].join(' | '));

// Collection reward chests ("Contains the Essence of Time and Space and a Recipe: The Mechanism"):
// the essence comes out of the chest, and the recipe means crafting The Mechanism needs that collection.
const RD = await J('audit/rewarddesc.json');
const opens = {}, salvage = {};
const rewardOf = (itemId) => Object.entries(coll).filter(([, a]) => a.reward.some(([i]) => i === Number(itemId))).map(([id]) => Number(id));
for (const [cid, it] of Object.entries(RD)) {
  const m = it.d.match(/Contains (?:the |an? )?(.+?)(?: and a Recipe: (.+?))?\.?$/m);
  if (!m || it.t !== 'Container') continue;
  const what = m[1].replace(/^book\s+["“]?|["”]$/g, '');
  if (idOfName.has(what)) opens[idOfName.get(what)] = Number(cid);
  if (m[2] && idOfName.has(m[2])) needs[idOfName.get(m[2])] = [...new Set([...(needs[idOfName.get(m[2])] || []), ...rewardOf(cid)])];
}
// "Salvaged from the Perfected Daysword." on Spirit of ... items.
for (const [id, v] of Object.entries(await J('audit/leaves.json'))) {
  const m = (v.desc || '').match(/(?:Salvaged from|Obtained by salvaging) (?:the |an? )?(?:backpack )?([^.]+)\./i);
  if (!m) continue;
  const src = [m[1], `The ${m[1]}`, m[1].replace(/^./, (c) => c.toUpperCase())].find((x) => idOfName.has(x));
  if (src) salvage[id] = idOfName.get(src);
}
console.log('opens', Object.keys(opens).length, 'salvage', Object.keys(salvage).length);

// Names of collection items the API hides (looked up on the wiki).
const hidden = Object.fromEntries(Object.entries(B).filter(([, v]) => v.wiki).map(([id, v]) => [id, v.name]));
// One-off items found in the world (Gen 2 precursor parts such as Nuhoch Saliva): how-to from the
// item's wiki page, counted as about a day each.
for (const n of cur.found || []) {
  const t = page(n);
  const i = t.search(/==\s*Acquisition\s*==/);
  const how = i < 0 ? '' : plain(t.slice(i).replace(/^==[^\n]*\n/, '').split(/\n==[^=]/)[0].replace(/^=+[^\n]*=+$/gm, ''));
  for (const [id, it] of allItems) if (it === n && !legSet.has(Number(id))) earned[/^\d+$/.test(id) ? Number(id) : id] = { perDay: 1, how: `One-off: ${how || 'see the wiki page.'}`.slice(0, 400) };
  if (!idOfName.has(n)) console.log('found: unknown item', n);
}
await writeFile('docs/acquire.json', JSON.stringify({ coll, extra, gives, needs, trades, tradeFor, opens, salvage, earned, hidden, roots: [...roots].sort((a, b) => a - b) }));
console.log({ trades: Object.keys(trades).length, collections: Object.keys(coll).length, itemBits, howFound, roots: roots.size, earned: Object.keys(earned).length });
