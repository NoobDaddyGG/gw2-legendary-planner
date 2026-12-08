// Ranks every legendary for one account: days to finish first (time gates), then gold.
import { plan, unitCosts } from './planner.js?v=10';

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

// data: recipes.json; holdings/owned from readAccount; prices: Map(id -> copper).
// Achievement chain for an item: the achievements that reward it plus all prerequisites, prerequisites first.
// If several achievements reward the item, the caller picks one chain (see bestChain).
export function achChain(data, achId) {
  const out = [], seen = new Set();
  const add = (a) => { if (seen.has(a) || !data.ach?.[a]) return; seen.add(a); for (const p of data.ach[a].pre) add(p); out.push(a); };
  add(achId);
  return out;
}

// The route with the most progress (ties: fewest steps).
// Only achievements that give at least the amount needed count as a route (one Blood Ruby from an
// achievement is not a route to 250 of them).
export function bestChain(data, itemId, progress, need = 1) {
  let best = null;
  for (const a of data.achFor?.[itemId] || []) {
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

export function rankAll(data, holdings, owned, prices, progress = null) {
  const name = (id) => data.items[id]?.n || String(id);
  const cost = unitCosts(data.recipes, prices);
  const rows = [];
  for (const id of data.legendaries) {
    if (!data.recipes[id]) continue;
    const p = plan(id, data.recipes, holdings, undefined, prices);
    const blockers = [], currencies = [], collections = [];
    let gold = 0, haveValue = 0, needValue = 0;
    for (const [i, n] of p.used) { const c = cost(i); if (Number.isFinite(c)) haveValue += n * c; }
    for (const [i, n] of p.missing) {
      const g = GATES[name(i)];
      if (g) blockers.push({ id: i, need: n, why: g.why, days: DAY(g, n) });
      else if (!prices.has(i) && bestChain(data, i, progress, n)) collections.push({ id: i, need: n, ...bestChain(data, i, progress, n) });
      else if (i === 'c1') { gold += n; needValue += n; }
      else if (prices.has(i)) { gold += n * prices.get(i); needValue += n * prices.get(i); }
      else if (typeof i === 'string') currencies.push({ id: i, need: n });
      else blockers.push({ id: i, need: n, why: 'Earned in game (not on the Trading Post): see the wiki for where to get it', days: null });
    }
    for (const s of p.steps) {
      const g = GATES[name(s.id)];
      if (g?.daily) blockers.push({ id: s.id, need: s.crafts, why: g.why, days: DAY(g, s.crafts) });
    }
    const days = Math.max(0, ...blockers.map((b) => b.days || 0));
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
    rows.push({ id, name: name(id), owned: owned.has(id), days, gold: Math.round(gold), covered, materials: mat,
      collections, colDone, colTotal, unknown: blockers.filter((b) => b.days === null).length, blockers, currencies, plan: p });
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
