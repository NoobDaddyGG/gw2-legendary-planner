// Legendary Planner engine. Runs in the player's browser; the API key never leaves it.
// Pure functions (no network) are exported for tests; readAccount() does the fetching.

const API = 'https://api.guildwars2.com/v2';

// ---------- 1. Account reader ----------
export async function readAccount(key, fetchFn = fetch) {
  const get = async (path) => {
    const sep = path.includes('?') ? '&' : '?';
    const r = await fetchFn(`${API}/${path}${sep}access_token=${encodeURIComponent(key)}`);
    if (!r.ok) throw new Error(`${path}: ${r.status}`);
    return r.json();
  };
  const optional = (p) => get(p).catch(() => null); // e.g. no tradingpost scope
  // Check the key first, so a wrong key or a missing permission gets a clear message.
  const token = await get('tokeninfo').catch((e) => {
    throw new Error(/: 40[13]$/.test(e.message) ? 'This API key is not valid. Copy it again from account.arena.net (Applications).' : `Could not reach the GW2 API (${e.message}). Try again in a minute.`);
  });
  const missing = ['account', 'inventories', 'characters', 'wallet'].filter((p) => !token.permissions?.includes(p));
  if (missing.length) throw new Error(`API key needs these permissions: ${missing.join(', ')}`);
  const [materials, bank, shared, wallet, characters, armory, delivery, achievements, recipes, skins] = await Promise.all([
    get('account/materials'), get('account/bank'), get('account/inventory'),
    get('account/wallet'), get('characters?ids=all'), optional('account/legendaryarmory'), optional('commerce/delivery'),
    optional('account/achievements'), optional('account/recipes'), optional('account/skins'),
  ]);
  const out = collectHoldings({ materials, bank, shared, wallet, characters, armory, delivery });
  // Collection progress needs the "progression" permission; without it progress is unknown (null).
  out.armoryKnown = !!armory;
  // Recipes the account knows ("unlocks" permission) and its best crafting level per discipline.
  out.knownRecipes = recipes ? new Set(recipes) : null;
  out.skins = skins ? new Set(skins) : null;
  out.crafting = new Map();
  for (const c of characters || []) for (const d of c.crafting || []) out.crafting.set(d.discipline, Math.max(out.crafting.get(d.discipline) || 0, d.rating));
  out.progress = achievements ? new Map(achievements.map((a) => [a.id, a])) : null;
  return out;
}

// Turn raw API responses into: Map(id -> { total, where: Map(location -> count) }).
// Item ids are numbers; currencies are 'c<id>'.
export function collectHoldings({ materials = [], bank = [], shared = [], wallet = [], characters = [], armory = [], delivery = null }) {
  const h = new Map();
  const add = (id, n, where) => {
    if (!id || !n) return;
    const e = h.get(id) || { total: 0, where: new Map() };
    e.total += n;
    e.where.set(where, (e.where.get(where) || 0) + n);
    h.set(id, e);
  };
  for (const m of materials) add(m.id, m.count, 'Material storage');
  for (const s of bank) if (s) add(s.id, s.count, 'Bank');
  for (const s of shared) if (s) add(s.id, s.count, 'Shared slots');
  for (const w of wallet) add(`c${w.id}`, w.value, 'Wallet');
  for (const c of characters) {
    for (const bag of c.bags || []) {
      if (!bag) continue;
      add(bag.id, 1, `${c.name} (bag)`);
      for (const s of bag.inventory || []) if (s) add(s.id, s.count, c.name);
    }
    // Legendaries worn from the armory are not items the account can spend (Sunrise for Eternity).
    for (const e of c.equipment || []) if (!/LegendaryArmory/.test(e.location || '')) add(e.id, 1, `${c.name} (equipped)`);
  }
  for (const d of delivery?.items || []) add(d.id, d.count, 'Trading Post pickup');
  // Copies unlocked per legendary (the armory holds up to 2 of a ring or one-handed weapon, more runes/sigils).
  const armoryCounts = new Map((armory || []).map((a) => [a.id, a.count || 1]));
  return { holdings: h, ownedLegendaries: new Set(armoryCounts.keys()), armoryCounts };
}

// ---------- 2. Have vs need (top-down) ----------
// Walk the recipe tree from the legendary down. At every node, use what the account already
// holds first (a finished gift counts before its raw materials), then craft the rest.
// Each legendary gets its own copy of the holdings so plans don't steal from each other.
// Optional prices: Map(id -> instant-buy price in copper). With prices, an item that is
// cheaper to buy than to craft (after counting what the account already holds) is bought.
// opts.earned: items earned in game (data.earned). A vendor exchange for one of them (Gift of Battle for
// Badges of Honor, Emblem of the Avenger for Emblems of the Conqueror) is used only when the account
// already has what the vendor wants; otherwise the item is shown as "earn it".
export function plan(rootId, recipes, holdings, pickRecipe = defaultPick, prices = null, opts = {}) {
  const cost = prices ? unitCosts(recipes, prices) : null;
  const pool = new Map([...holdings].filter(([id]) => id !== 'c1').map(([id, e]) => [id, e.total])); // coin is spent, not "held"
  const used = new Map();     // id -> count taken from the account
  const missing = new Map();  // id -> count still needed (leaves only)
  const steps = [];           // crafting steps, children before parents
  const opened = new Map();   // container id -> items already taken from one opened container
  const take = (id, n) => {
    const have = pool.get(id) || 0;
    const t = Math.min(have, n);
    if (t) { pool.set(id, have - t); used.set(id, (used.get(id) || 0) + t); }
    return n - t;
  };
  // Each call returns a tree node: { id, need, have, how, crafts?, kids } for the detail page.
  const need = (id, n, path, root) => {
    let rest = root ? n : take(id, n);    // the legendary itself is the goal, never "used"
    const node = { id, need: n, have: n - rest, how: 'have', kids: [] };
    if (!rest) return node;
    // Skip loops such as Mystic Forge material promotion (T6 needs T6): buy those instead.
    const next = new Set(path).add(id);
    let ok = path.size < 14 && (recipes[id] || []).filter((x) => !x.ing.some(([i]) => next.has(i)));
    // Skip a recipe that needs something the account can't get (no recipe, not on the Trading Post,
    // not earned, not from a collection) and doesn't hold: Eternity from Memory of Sunrise needs Sunrise in
    // the armory. A recipe that uses such an item the account does hold goes first.
    if (ok && ok.length > 1 && prices) {
      const free = (i) => typeof i !== 'number' || recipes[i] || prices.has(i) || opts.earned?.[i] || opts.achFor?.[i];
      const k = (x) => Math.ceil(rest / (x.out || 1));
      const live = ok.filter((x) => x.ing.every(([i, c]) => free(i) || (pool.get(i) || 0) >= c * k(x)));
      const held = live.filter((x) => x.ing.some(([i]) => !free(i)));
      if (held.length) ok = held; else if (live.length) ok = live;
    }
    // A recipe that needs a recipe sheet the account hasn't learned goes last when another way exists
    // (Gift of Claws: Ward Crafter Lucirae instead of buying Recipe: Gift of Claws).
    if (ok && ok.length > 1 && opts.sheets) {
      const free = ok.filter((x) => !x.sheet || opts.known?.has(x.learn) || x.sheet.some((sh) => (pool.get(sh) || 0) > 0));
      if (free.length) ok = free;
    }
    let r = ok && ok.length && pickRecipe(ok, pool, rest);
    if (r && cost && !root && prices.has(id)) {
      const crafts = Math.ceil(rest / (r.out || 1));
      // A recipe sheet the account still needs counts too (no source at all: buy the item instead).
      const sheet = r.sheet && opts.sheets && !opts.known?.has(r.learn) && !r.sheet.some((x) => (pool.get(x) || 0) > 0) ? Math.min(...r.sheet.map((x) => cost(x))) : 0;
      const craft = sheet + r.ing.reduce((s, [i, c]) => { const k = Math.max(0, c * crafts - (pool.get(i) || 0)); return k ? s + k * cost(i) : s; }, 0);
      if (rest * prices.get(id) <= craft) r = null; // buying is cheaper
      // A vendor that wants wallet currency (or reward items) the account doesn't have is not a real
      // option when the item is on the Trading Post: buy it there instead.
      else if (r.src === 'vendor' && !r.ing.every(([i, c]) => i === 'c1' || (pool.get(i) || 0) >= c * crafts)) r = null;
    }
    if (r && r.src === 'vendor' && opts.earned?.[id]) {
      const crafts = Math.ceil(rest / (r.out || 1));
      if (!r.ing.every(([i, c]) => i === 'c1' || (pool.get(i) || 0) >= c * crafts)) r = null;
    }
    if (!r) { missing.set(id, (missing.get(id) || 0) + rest); node.how = 'missing'; return node; }
    // One opened container gives all it holds: a second item from a chest this plan already opens
    // (Chest of Ancient Knowledge: Box of Recipes: The Device and Essence of Ancient Knowledge) is free.
    if (r.src === 'open' && rest === 1) {
      const c = r.ing[0][0], got = opened.get(c);
      if (got && !got.has(id)) {
        got.add(id);
        node.how = 'open'; node.crafts = 1; node.from = c;
        steps.push({ id, crafts: 1, src: 'open', out: 1, ing: r.ing, same: true });
        return node;
      }
      if (!got) opened.set(c, new Set([id]));
    }
    const crafts = Math.ceil(rest / (r.out || 1));
    node.how = r.src; node.crafts = crafts; node.vendor = r.vendor;
    for (const [ing, c] of r.ing) node.kids.push(need(ing, c * crafts, next, false));
    // Same item, same recipe again (e.g. ingots for two gifts): merge into the earlier step.
    const same = steps.find((s) => s.id === id && s.ing === r.ing);
    if (same) same.crafts += crafts;
    else steps.push({ id, crafts, src: r.src, disc: r.disc, rating: r.rating, out: r.out || 1, ing: r.ing, vendor: r.vendor, note: r.note, sheet: r.sheet, learn: r.learn, req: r.req, reqAch: r.reqAch, reqSkin: r.reqSkin, unlock: r.unlock });
    return node;
  };
  const tree = need(rootId, 1, new Set(), true);
  return { used, missing, steps, tree };
}

// Cheapest gold cost of one unit: buy it, or craft it from the cheapest ingredients.
// Items with no price and no recipe (reward-only) cost Infinity, so buying a finished item wins over
// crafting it from reward-only parts. Wallet currencies cost 0 gold.
export function unitCosts(recipes, prices) {
  const memo = new Map();
  const cost = (id, path = new Set()) => {
    if (memo.has(id)) return memo.get(id);
    if (path.has(id)) return Infinity;
    const next = new Set(path).add(id);
    let best = id === 'c1' ? 1 : prices.has(id) ? prices.get(id) : Infinity;
    for (const r of recipes[id] || []) {
      const c = r.ing.reduce((s, [i, n]) => s + n * cost(i, next), 0) / (r.out || 1);
      if (c < best) best = c;
    }
    if (typeof id === 'string' && best === Infinity) best = 0; // wallet currencies: time, not gold
    if (!path.size || best !== Infinity) memo.set(id, best);
    return best;
  };
  return (id) => cost(id);
}

// Prefer normal crafting over the Mystic Forge when both exist (fewer random outcomes).
// Then the Mystic Forge, then vendors (cheapest-looking offer: fewest cost types).
// Among vendor offers: one the wallet can already pay, else the most common currency.
const CURRENCY_RANK = { c2: 1, c1: 2, c23: 3, c45: 4, c32: 4, c7: 4 }; // karma, coin, spirit shard, volatile magic, unbound magic, fractal relic
function defaultPick(list, pool = new Map(), rest = 1) {
  const r = list.find((x) => x.src === 'craft') || list.find((x) => x.src === 'mf');
  if (r) return r;
  const afford = (x) => x.ing.every(([i, c]) => (pool.get(i) || 0) >= c * Math.ceil(rest / (x.out || 1)));
  const rank = (x) => Math.max(...x.ing.map(([i]) => CURRENCY_RANK[i] || 9));
  return [...list].sort((a, b) => afford(b) - afford(a) || rank(a) - rank(b) || a.ing.length - b.ing.length)[0];
}

// Where each used item sits, for the "You have" list.
export function locations(id, holdings) {
  return [...(holdings.get(id)?.where || [])].map(([where, count]) => ({ where, count }));
}
