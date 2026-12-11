// Pure recipe logic for the Legendary Planner.
// A recipe is { src: 'craft' | 'mf', out: n, ing: [[itemId, count], ...], disc?: [..], rating?: n }

// Official /v2/recipes entries -> our shape. Currency/guild ingredients are kept with a prefix.
export function fromOfficial(r) {
  return {
    src: 'craft',
    out: r.output_item_count || 1,
    ing: (r.ingredients || []).map((i) => [i.type && i.type !== 'Item' ? `${i.type[0].toLowerCase()}${i.id}` : (i.id ?? i.item_id), i.count]),
    disc: r.disciplines || [],
    rating: r.min_rating ?? 0,
    // Learned from a recipe sheet (bought or earned), not known by default: the API recipe id.
    ...((r.flags || []).includes('LearnedFromItem') ? { learn: r.id } : {}),
  };
}

// GW2 wiki Semantic MediaWiki "ask" result rows (Mystic Forge) -> [outputId, recipe]
export function fromWiki(row) {
  const p = row.printouts;
  const outId = p['Has output game id']?.[0];
  const ing = (p['Has ingredient with id'] || []).map((x) => [x['Has ingredient id']?.item?.[0], x['Has ingredient quantity']?.item?.[0]]);
  if (!outId || !ing.length || ing.some(([id, n]) => !id || !n)) return null; // incomplete wiki entry
  return [outId, { src: 'mf', out: p['Has output quantity']?.[0] || 1, ing }];
}

export function addRecipe(map, outId, rec) {
  const key = JSON.stringify(rec.ing);
  const list = map.get(outId) || [];
  if (!list.some((r) => JSON.stringify(r.ing) === key)) list.push(rec);
  map.set(outId, list);
}

// Keep only recipes reachable from the roots (legendaries). Returns { recipes: {id: [..]}, leaves: [ids] }
export function closure(roots, map, maxDepth = 12) {
  const recipes = {};
  const leaves = new Set();
  const stack = roots.map((id) => [id, 0]);
  const seen = new Set();
  while (stack.length) {
    const [id, d] = stack.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    const list = map.get(id);
    if (!list || d >= maxDepth) { leaves.add(id); continue; }
    recipes[id] = list;
    for (const r of list) for (const [ing] of r.ing) if (typeof ing === 'number') stack.push([ing, d + 1]);
  }
  return { recipes, leaves: [...leaves] };
}

// Wiki vendor row ([[Sells item::X]]|?Sells item|?Has item cost|?Has item quantity) -> [itemName, recipe] or null.
// Costs are named currencies ('Coin', 'Karma', ...) or items; ids come from the lookup. Unknown cost -> skip offer.
export function fromVendor(row, idOf) {
  const p = row.printouts || {};
  const name = p['Sells item']?.[0]?.fulltext;
  const costs = p['Has item cost'] || [];
  if (!name || !costs.length) return null;
  const ing = [];
  for (const c of costs) {
    const n = Number(c['Has item value']?.item?.[0]);
    const id = idOf(c['Has item currency']?.item?.[0]);
    if (!n || id == null) return null;
    ing.push([id, n]);
  }
  return [name, { src: 'vendor', out: Number(p['Has item quantity']?.[0]) || 1, ing, vendor: String(row.fulltext || '').split('#')[0] }];
}
