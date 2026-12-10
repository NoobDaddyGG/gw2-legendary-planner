// One-off audit dump: raw achievements, categories, groups, recipes and bit-item names -> audit/*.json
import { writeFile, mkdir } from 'node:fs/promises';
import { API, sleep, get, all, names } from '../lib/gw2api.mjs';
await mkdir('audit', { recursive: true });
const achIds = (await get(`${API}/achievements`)).data;
const achList = []; const skipped = [];
for (let i = 0; i < achIds.length; i += 200) {
  const ids = achIds.slice(i, i + 200);
  try { achList.push(...(await get(`${API}/achievements?ids=${ids.join(',')}`, 2)).data); }
  catch { for (const id of ids) { try { achList.push((await get(`${API}/achievements/${id}`, 1)).data); } catch { skipped.push(id); } } }
  await sleep(250);
}
console.log('achievements', achList.length, 'skipped', skipped.length);
await writeFile('audit/achievements.json', JSON.stringify(achList));
await writeFile('audit/skipped.json', JSON.stringify(skipped));
await writeFile('audit/categories.json', JSON.stringify((await get(`${API}/achievements/categories?ids=all`)).data));
await writeFile('audit/groups.json', JSON.stringify((await get(`${API}/achievements/groups?ids=all`)).data));
await writeFile('audit/recipes.json', JSON.stringify(await all('recipes')));
const bitItems = [...new Set(achList.flatMap((a) => [...(a.bits || []).filter((b) => b.type === 'Item').map((b) => b.id), ...(a.rewards || []).filter((r) => r.type === 'Item').map((r) => r.id)]))];
const info = await names(bitItems);
await writeFile('audit/bititems.json', JSON.stringify(Object.fromEntries(info)));
console.log('bit items', bitItems.length, 'named', info.size);
