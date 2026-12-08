// Shared helpers for the public GW2 API (no key).
export const API = 'https://api.guildwars2.com/v2';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const HEADERS = { 'User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)', 'Api-User-Agent': 'gw2-legendary-planner/1.0 (https://github.com/NoobDaddyGG/gw2-legendary-planner)' };

export async function get(url, tries = 4) {
  for (let i = 0; ; i++) {
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) return { data: await res.json(), pages: Number(res.headers.get('x-page-total') || 1) };
    if (i >= tries || ![429, 500, 502, 503, 504].includes(res.status)) throw new Error(`${res.status} ${url}`);
    await sleep(3000 * (i + 1));
  }
}

// Page through a bulk endpoint, 200 per page, gently (the API allows about 5 requests a second).
export async function all(endpoint) {
  const first = await get(`${API}/${endpoint}?page=0&page_size=200`);
  const rows = [...first.data];
  for (let p = 1; p < first.pages; p++) {
    rows.push(...(await get(`${API}/${endpoint}?page=${p}&page_size=200`)).data);
    await sleep(250);
  }
  return rows;
}

export async function names(ids) {
  const map = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await get(`${API}/items?ids=${ids.slice(i, i + 200).join(',')}`);
    for (const it of data) map.set(it.id, { name: it.name, icon: it.icon, rarity: it.rarity });
    await sleep(250);
  }
  return map;
}

