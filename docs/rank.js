// Ranks every legendary for one account: days to finish first (time gates), then gold.
import { plan, unitCosts } from './planner.js?v=17';

// Time gates, matched by item name. Rates are per account and are estimates for a regular player.
// daily: crafting limit per day. perDay: typical earn rate per day. Leaves with no price and
// no recipe that are not listed here are shown as "unknown source" blockers.
export const GATES = {
  'Lump of Mithrillium': { daily: 1, why: 'Daily craft (1 per day)' },
  'Spool of Thick Elonian Cord': { daily: 1, why: 'Daily craft (1 per day)' },
  'Glob of Elder Spirit Residue': { daily: 1, why: 'Daily craft (1 per day)' },
  'Spool of Silk Weaving Thread': { daily: 1, why: 'Daily craft (1 per day)' },
  'Charged Quartz Crystal': { daily: 1, why: 'Daily craft (1 per day)' },
  'Gift of Exploration': { perDay: 1 / 7, why: 'Map completion (about a week of play each)' },
  'Gift of Battle': { perDay: 1 / 3, why: 'WvW reward track (about 3 days each)' },
  'Legendary Insight': { perDay: 25 / 7, why: 'Raids and strikes (about 25 a week)' },
};

const DAY = (g, n) => Math.ceil(g.daily ? n / g.daily : n / g.perDay);

// Collection order: "X" before "X I" before "X II" ... (roman numeral tiers), otherwise by name.
const ROMAN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6 };
const tierOf = (n) => { const m = n.match(/^(.*?)\s+([IVX]+)\b(?::|$)/); return m ? [m[1], ROMAN[m[2]] || 9] : [n, 0]; };
const byTier = (data) => (x, y) => {
  const [a, i] = tierOf(data.ach[x]?.n || ''), [b, j] = tierOf(data.ach[y]?.n || '');
  return a === b ? i - j : a < b ? -1 : 1;
};

// Which collection gives an item (e.g. Bolt I gives the Experimental Sword that Bolt II collects).
const givers = new WeakMap();
function giverIndex(data) {
  if (givers.has(data)) return givers.get(data);
  const m = new Map();
  for (const [id, a] of Object.entries(data.ach || {})) {
    if (!a.sub) continue; // only hand-checked collections (docs/acquire.json), not every achievement
    for (const [i] of a.reward || []) (m.get(i) || m.set(i, []).get(i)).push(Number(id));
  }
  givers.set(data, m);
  return m;
}

// Achievement chain for an achievement: everything it depends on, dependencies first.
// Dependencies: prerequisites, sub-collections ("Complete the Visions of Istan collection") and
// the collections that give one of its collection items. Tiers in order (I before II).
export function achChain(data, achId) {
  const give = giverIndex(data);
  const out = [], seen = new Set();
  const add = (a) => {
    if (seen.has(a) || !data.ach?.[a]) return;
    seen.add(a);
    const x = data.ach[a];
    const deps = [...(x.pre || []), ...(x.sub || []), ...(x.bits || []).filter((b) => b[0] === 'i').flatMap((b) => give.get(b[1]) || [])];
    for (const d of [...new Set(deps)].sort(byTier(data))) add(d);
    out.push(a);
  };
  add(achId);
  return out;
}

// Materials a chain still costs: collection items that are crafted, forged, bought from a vendor or
// on the Trading Post (not the ones another collection of the chain gives), plus hand-checked extras
// from the wiki (e.g. the six Astral weapons for Vision I). Done collections and done rows cost nothing.
export function chainCost(data, chain, progress, prices, skip = new Set()) {
  const give = giverIndex(data);
  const inChain = new Set(chain.map((c) => c.id ?? c));
  const out = new Map();
  const add = (i, n) => out.set(i, (out.get(i) || 0) + n);
  for (const c of chain) {
    const id = c.id ?? c, p = achProgress(data, id, progress);
    if (p.done) continue;
    (data.ach[id].bits || []).forEach((b, k) => {
      if (b[0] !== 'i' || p.bits.has(k)) return;
      if ((give.get(b[1]) || []).some((g) => inChain.has(g))) return;
      if (skip.has(b[1])) return; // a precursor tier the legendary itself is built from: crafted once, the skin unlocks
      const own = data.tradeFor?.[id]?.[b[1]];
      if (own) for (const [i, n] of own) add(i, n); // e.g. 175 staves for Chuka, 250 for The Dreamer
      else if (data.recipes[b[1]] || prices.has(b[1])) add(b[1], 1);
    });
    for (const [i, n] of data.extra?.[id] || []) add(i, n);
  }
  return out;
}

// The route with the most progress (ties: fewest steps).
// Only achievements that give at least the amount needed count as a route (one Blood Ruby from an
// achievement is not a route to 250 of them).
export function bestChain(data, itemId, progress, need = 1) {
  let best = null;
  for (const a of data.achFor?.[itemId] || []) {
    // For an item earned in game anyway (Charged Quartz Crystal), only legendary collections count,
    // not every achievement that happens to give a few (a Halloween one).
    if (data.earned?.[itemId] && !data.ach[a]?.leg) continue;
    // Done: its reward was already given. If the item is still missing, it went into something else,
    // so this collection is no longer a source (a re-buy vendor or another route has to be used).
    if (progress?.get(Number(a))?.done) continue;
    const got = (data.ach[a]?.reward || []).find(([i]) => Number(i) === Number(itemId))?.[1] || 0;
    if (got < need) continue;
    const chain = achChain(data, a).map((id) => ({ id, ...achProgress(data, id, progress) }));
    const done = chain.reduce((s, c) => s + c.current, 0), total = chain.reduce((s, c) => s + c.max, 0);
    if (!best || done / total > best.done / best.total || (done / total === best.done / best.total && total < best.total)) best = { chain, done, total };
  }
  return best;
}

// Progress of one achievement: { done, current, max }. progress = Map from /v2/account/achievements or null.
export function achProgress(data, id, progress) {
  const a = data.ach[id], m = progress?.get(id);
  const max = m?.max || a.max || 1;
  return { done: !!m?.done, current: m?.done ? max : Math.min(m?.current || 0, max), max, bits: new Set(m?.bits || []) };
}

// counts: Map(id -> copies unlocked in the legendary armory), optional. A legendary with every copy the
// armory allows (data.armoryMax, default 1) is complete: 100% covered, nothing to plan.
export function rankAll(data0, holdings, owned, prices, progress = null, counts = null) {
  // Re-buy offers (Grandmaster Craftsman Hobbs sells a collection's reward again) only count once that
  // collection is done; before that the item comes from the collection itself.
  const data = { ...data0, recipes: Object.fromEntries(Object.entries(data0.recipes).map(([i, rs]) =>
    [i, rs.some((r) => r.rebuy) ? rs.filter((r) => !r.rebuy || progress?.get(r.rebuy)?.done) : rs])) };
  // A reward box whose collection is done and that the account no longer holds is gone: drop "open it"
  // where the item has another way (Solution: Upper Bound from the Aetherblade Quartermaster).
  if (progress) for (const [i, rs] of Object.entries(data.recipes)) {
    if (rs.length < 2) continue;
    const gone = (r) => r.src === 'open' && r.ing.every(([c]) => !data.recipes[c] && !prices.has(c) && !(holdings.get(c)?.total > 0)
      && (data.achFor?.[c] || []).length && data.achFor[c].every((a) => progress.get(Number(a))?.done));
    if (rs.some(gone) && !rs.every(gone)) data.recipes[i] = rs.filter((r) => !gone(r));
  }
  const name = (id) => data.items[id]?.n || String(id);
  const cost = unitCosts(data.recipes, prices);
  const rows = [];
  for (const id of data.legendaries) {
    if (!data.recipes[id] && !data.achFor?.[id]) continue;
    // Pass 1: the cheapest plan. Then decide, per missing part that a collection gives, whether to do
    // the collection (always when it can't be bought; when it can, only if the collection is cheaper).
    // Pass 1: the cheapest plan. Then decide, per missing part that a collection gives, whether to do
    // the collection (always when it can't be bought; when it can, only if the collection is cheaper).
    // Pass 2+: one plan for the legendary plus every chosen collection's materials, so they share the
    // account's materials. Items that come from a collection are not bought. Collection materials can
    // need other collections (Astralaria II asks for The Device from Astralaria I), so repeat.
    // The legendary is made, never bought whole: no Trading Post price for it or for the container
    // it is opened from (Aetheric Anchor for Ancora).
    const base = new Map(prices);
    base.delete(id);
    for (const r of data.recipes[id] || []) if (r.src === 'open') for (const [i] of r.ing) base.delete(i);
    // One free copy from an achievement's choice box (Eikasia: pick light, medium or heavy). Extra copies
    // come from a vendor. Achievement not done, or its box still unopened: use the box. Done and the
    // box used on another weight: use the vendor.
    let recipes = data.recipes;
    const opens = (data.recipes[id] || []).filter((r) => r.src === 'open' && r.ing.some(([c]) => data.achFor?.[c]));
    if (opens.length && (data.recipes[id] || []).some((r) => r.src === 'vendor')) {
      const used = opens.every((r) => r.ing.every(([c]) => (data.achFor[c] || []).some((a) => progress?.get(Number(a))?.done) && !(holdings.get(c)?.total > 0)));
      recipes = { ...data.recipes, [id]: data.recipes[id].filter((r) => (used ? !opens.includes(r) : r.src !== 'vendor')) };
    }
    const p1 = plan(id, recipes, holdings, undefined, base, { earned: data.earned });
    const inTree = new Set();
    const mark = (n) => { inTree.add(n.id); n.kids.forEach(mark); };
    mark(p1.tree);
    const routes = [];
    let p = p1;
    for (let pass = 0; pass < 4; pass++) {
      let added = 0;
      for (const [i, n] of p.missing) {
        if (routes.some((r) => r.id === i)) continue;
        const best = bestChain(data, i, progress, n); // a collection that gives it wins over "earn it"
        if (!best) continue;
        const extra = chainCost(data, best.chain, progress, prices, inTree);
        if (prices.has(i)) {
          const gold = [...extra].reduce((s, [x, k]) => s + k * cost(x), 0);
          if (!(gold < n * prices.get(i))) continue;
        }
        routes.push({ id: i, need: n, ...best, extra });
        added++;
      }
      if (!added) break;
      // Collections shared by two routes cost once.
      const seen = new Set(), goal = new Map([[id, 1]]);
      for (const r of routes) {
        const own = r.chain.filter((c) => !seen.has(c.id));
        own.forEach((c) => seen.add(c.id));
        for (const [x, k] of chainCost(data, own, progress, prices, inTree)) goal.set(x, (goal.get(x) || 0) + k);
      }
      const goalRecipes = { ...recipes, goal: [{ src: 'goal', out: 1, ing: [...goal] }] };
      // Items a chosen collection gives cost nothing here (the collection's materials are in the goal),
      // so a part made from them is crafted, not bought (Fledgling Constellation for Wages of Stars).
      const pr = new Map(base);
      for (const r of routes) pr.set(r.id, 0);
      p = plan('goal', goalRecipes, holdings, undefined, pr, { earned: data.earned });
      p.steps = p.steps.filter((s) => s.id !== 'goal');
      p.extraTree = p.tree.kids.slice(1);
      p.tree = p.tree.kids[0];
    }
    // Steps that need an achievement first: vendors that only sell after it (Dugan, Agaleus Container)
    // and recipes a collection teaches (The Mechanism from Astralaria III).
    for (const st of p.steps) for (const a of data.needs?.[st.id] || []) {
      if (routes.some((r) => r.chain.some((c) => c.id === a))) continue;
      const chain = achChain(data, a).map((x) => ({ id: x, ...achProgress(data, x, progress) }));
      routes.push({ id: st.id, need: 0, chain, done: chain.reduce((s, c) => s + c.current, 0), total: chain.reduce((s, c) => s + c.max, 0), extra: new Map(), unlock: true });
    }
    const routed = new Set(routes.filter((r) => !r.unlock).map((r) => r.id));
    const blockers = [], currencies = [], collections = routes;
    let gold = 0, haveValue = 0, needValue = 0;
    for (const [i, n] of p.used) { const c = cost(i); if (Number.isFinite(c)) haveValue += n * c; }
    for (const [i, n] of p.missing) {
      const g = GATES[name(i)], e = data.earned?.[i];
      if (routed.has(i)) continue;
      if (g && !g.daily) blockers.push({ id: i, need: n, why: g.why, days: DAY(g, n) });
      else if (e) blockers.push({ id: i, need: n, why: e.how, days: Math.ceil(n / e.perDay) });
      else if (i === 'c1') { gold += n; needValue += n; }
      else if (prices.has(i)) { gold += n * prices.get(i); needValue += n * prices.get(i); }
      else if (typeof i === 'string') currencies.push({ id: i, need: n });
      else if ((data.achFor?.[i] || []).length && data.achFor[i].every((a) => progress?.get(Number(a))?.done)) {
        // One-time collection reward the account already received: it was used for something else.
        const by = data.achFor[i].map((a) => data.ach[a]?.n).filter(Boolean).join(' / ');
        blockers.push({ id: i, need: n, once: true, why: `Given once by the ${by} collection, which you have completed. Check your bank, bags and characters. If it was used, it cannot be earned again.`, days: null });
      }
      else blockers.push({ id: i, need: n, why: 'Earned in game (not on the Trading Post): see the wiki for where to get it', days: null });
    }
    for (const s of p.steps) {
      const g = GATES[name(s.id)];
      if (g?.daily) blockers.push({ id: s.id, need: s.crafts, why: g.why, days: DAY(g, s.crafts) });
    }
    collections.sort((a, b) => byTier(data)(a.chain.at(-1).id, b.chain.at(-1).id));
    // Collections take play time too. Rough estimate: about 8 collection steps a day, or a
    // hand-checked figure for long ones (data.ach[id].days). A chain is done in order, so they add up.
    const colSeen = new Set();
    let colDays = 0;
    for (const c of collections) for (const x of c.chain) {
      if (colSeen.has(x.id) || x.done) continue;
      colSeen.add(x.id);
      const a = data.ach[x.id];
      colDays += a.days ?? Math.ceil(Math.max(1, x.max - x.current) / 8);
    }
    const days = Math.max(colDays, ...blockers.map((b) => b.days || 0));
    blockers.sort((a, b) => (b.days ?? 1e9) - (a.days ?? 1e9));
    // Honest coverage: materials (by gold value) and collection steps count equally; time-gated and
    // unknown-source items still missing keep it below 100%. 100% only when nothing is missing.
    const mat = haveValue + needValue ? haveValue / (haveValue + needValue) : (p.missing.size ? 0 : 1);
    const colDone = collections.reduce((s, c) => s + c.done, 0), colTotal = collections.reduce((s, c) => s + c.total, 0);
    const parts = [mat];
    if (colTotal) parts.push(colDone / colTotal);
    for (const b of blockers) parts.push(0);
    let covered = parts.reduce((s, x) => s + x, 0) / parts.length;
    if (p.missing.size && covered > 0.99) covered = 0.99;
    rows.push({ id, name: name(id), owned: owned.has(id), days, colDays, gold: Math.round(gold), covered, materials: mat,
      collections, colDone, colTotal, unknown: blockers.filter((b) => b.days === null).length, blockers, currencies, plan: p });
  }
  for (const r of rows) {
    r.copies = counts?.get(r.id) || (r.owned ? 1 : 0);
    r.maxCopies = data0.armoryMax?.[r.id] || 1;
    r.complete = r.owned && r.copies >= r.maxCopies;
    if (r.complete) Object.assign(r, { covered: 1, materials: 1, days: 0, gold: 0, unknown: 0, blockers: [], currencies: [] });
  }
  // Not owned first; fully known plans first; fewest days; fewest unknown-source items; then least gold.
  rows.sort((a, b) => a.owned - b.owned || (a.unknown > 0) - (b.unknown > 0) || a.days - b.days || a.unknown - b.unknown || a.gold - b.gold);
  return rows;
}

// Instant-buy prices for every item in the trees (public endpoint, no key).
export async function fetchPrices(data, fetchFn = fetch) {
  const ids = [...new Set([...Object.keys(data.items)].filter((k) => /^\d+$/.test(k)))];
  const prices = new Map();
  // The prices endpoint sometimes answers 404/5xx for a valid batch: retry, then split the batch.
  const batch = async (list, depth = 0) => {
    for (let t = 0; t < 3; t++) {
      const r = await fetchFn(`https://api.guildwars2.com/v2/commerce/prices?ids=${list.join(',')}`).catch(() => null);
      if (r && (r.ok || r.status === 206)) {
        for (const p of await r.json()) if (p.sells?.unit_price) prices.set(p.id, p.sells.unit_price);
        return;
      }
      await new Promise((res) => setTimeout(res, 400 * (t + 1)));
    }
    if (list.length > 1 && depth < 4) {
      const h = Math.ceil(list.length / 2);
      await batch(list.slice(0, h), depth + 1); await batch(list.slice(h), depth + 1);
    }
  };
  for (let i = 0; i < ids.length; i += 200) await batch(ids.slice(i, i + 200));
  return prices;
}
