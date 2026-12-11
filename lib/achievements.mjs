// Link tree items to the achievements (collections) that reward them, plus their prerequisite chains.
// achList: rows from /v2/achievements. targets: item ids in the legendary trees.
// Returns { ach: { id: { n, req, max, bits, pre, reward } }, achFor: { itemId: [achId] } }.
// extra: achievement ids to keep as well (a vendor that sells only after them).
export function linkAchievements(achList, targets, extra = []) {
  const byId = new Map(achList.map((a) => [a.id, a]));
  const want = new Set(targets);
  const ach = {}, achFor = {};
  const keep = (id) => {
    if (ach[id] || !byId.has(id)) return;
    const a = byId.get(id);
    const tiers = a.tiers || [];
    ach[id] = {
      n: a.name,
      req: a.requirement || a.description || '',
      max: tiers.length ? tiers[tiers.length - 1].count : 1,
      bits: (a.bits || []).map((b) => (b.type === 'Text' ? ['t', b.text] : [b.type[0].toLowerCase(), b.id])),
      pre: a.prerequisites || [],
      reward: (a.rewards || []).filter((r) => r.type === 'Item').map((r) => [r.id, r.count || 1]),
    };
    for (const p of ach[id].pre) keep(p);
  };
  const REPEAT = ['Daily', 'Weekly', 'Monthly', 'Repeatable'];
  for (const a of achList) {
    if ((a.flags || []).some((f) => REPEAT.includes(f))) continue; // dailies etc. are not a route to a part
    for (const r of a.rewards || []) {
      if (r.type !== 'Item' || !want.has(r.id)) continue;
      (achFor[r.id] ||= []).includes(a.id) || achFor[r.id].push(a.id);
      keep(a.id);
    }
  }
  for (const id of extra) keep(id);
  return { ach, achFor };
}

// Account progress (/v2/account/achievements) for one achievement -> { done, current, max, bitsDone:Set }.
export function progressOf(id, a, mine) {
  const m = mine.get(id);
  return { done: !!m?.done, current: m?.current || 0, max: m?.max || a.max, bitsDone: new Set(m?.bits || []) };
}
