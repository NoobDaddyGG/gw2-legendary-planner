# GW2 Legendary Planner (unofficial fan site)

A free, non-commercial planner for Guild Wars 2. Paste a read-only API key and it ranks **every legendary** by how much of it your account already covers: materials, bank, bags, wallet, half-built gifts, and achievement/collection progress. Click a legendary to see its full tree, what you have and still need, the achievement steps, and a step-by-step guide.

Live: https://noobdaddygg.github.io/gw2-legendary-planner/

## Your API key
The key stays in your browser. It is only sent to the official GW2 API (`api.guildwars2.com`). Nothing is stored on a server. Needed permissions: account, inventories, characters, wallet, progression (tradingpost optional).

## How it works
| Part | What it does |
|---|---|
| `scripts/build-legendary.mjs` | Daily GitHub Action: builds `docs/recipes.json` (legendary recipe trees + collections) from the official API and Mystic Forge recipes from the GW2 Wiki |
| `docs/planner.js` | Reads your account in the browser and works out have/need per legendary |
| `docs/rank.js` | Ranks legendaries; buy-vs-craft on the Trading Post; time gates |
| `docs/vendors.json`, `docs/names.json` | Vendor costs snapshot (karma, spirit shards, etc.) from the wiki |

## Open source
MIT licence (see `LICENSE`). Run locally with Node 22:
```
node --test test/*.test.mjs
node scripts/build-legendary.mjs
npx serve docs
```

## Licences and notices
Mystic Forge recipes and vendor costs come from the [Guild Wars 2 Wiki](https://wiki.guildwars2.com), used under the GFDL 1.3. Built with AI assistance.

© ArenaNet LLC. All rights reserved. NCSOFT, ArenaNet, Guild Wars, Guild Wars 2, GW2, Guild Wars 2: Heart of Thorns, Guild Wars 2: Path of Fire, Guild Wars 2: End of Dragons, Guild Wars 2: Secrets of the Obscure, Guild Wars 2: Janthir Wilds, Guild Wars 2: Visions of Eternity, and all associated logos, designs, and composite marks are trademarks or registered trademarks of NCSOFT Corporation. All other trademarks are the property of their respective owners. This is an unofficial fan site and is not affiliated with ArenaNet or NCSOFT.
