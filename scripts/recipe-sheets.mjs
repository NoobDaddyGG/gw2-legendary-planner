// One-off audit: every recipe sheet in the game (/v2/items Consumable Unlock CraftingRecipe)
// -> audit/sheets.json { recipeId: [sheetItemId, ...] }, sheet names in audit/sheet-names.json.
import { writeFile } from 'node:fs/promises';
const UA = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };
const get = async (u) => { for (let t = 0; t < 4; t++) { const r = await fetch(u, { headers: UA }).catch(() => null); if (r?.ok || r?.status === 206) return r.json(); await new Promise((s) => setTimeout(s, 1000 * (t + 1))); } throw new Error(u); };
const ids = await get('https://api.guildwars2.com/v2/items');
const sheets = {}, names = {};
for (let i = 0; i < ids.length; i += 200) {
  for (const it of await get(`https://api.guildwars2.com/v2/items?ids=${ids.slice(i, i + 200).join(',')}`)) {
    const d = it.details;
    if (it.type !== 'Consumable' || d?.unlock_type !== 'CraftingRecipe') continue;
    names[it.id] = it.name;
    for (const r of [d.recipe_id, ...(d.extra_recipe_ids || [])].filter(Boolean)) (sheets[r] ||= []).push(it.id);
  }
}
await writeFile('audit/sheets.json', JSON.stringify(sheets));
await writeFile('audit/sheet-names.json', JSON.stringify(names));
console.log('items', ids.length, 'sheets', Object.keys(names).length, 'recipes', Object.keys(sheets).length);
