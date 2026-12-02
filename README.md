# Waystone

A persistent 2D world RPG for the family, in the spirit of Ultima Online with Stardew Valley's warmth. All names, art and lore are original.

**Status:** first slice. A seed-generated continent (24,000 tiles, about 25–30 minutes from the starting town to the coast) with 26 regions, streams, ponds, about a landmark per minute of walking and 72 waystones. Compass, a map that fills in as you explore, waystones to attune, landmarks to discover. First gathering (M2): double-click trees and rocks to chop and mine, skills that rise by use, a backpack with a weight limit, regrowth, and hidden rich spots. No crafting or other players yet.

![The continent, seed "waystone"](docs/maps/map-waystone-annotated.png)

## Play the walking test

Download [`dist/Waystone.html`](dist/Waystone.html) and double-click it (Chrome or Edge). Nothing to install, no server needed.

| Action | Keyboard and mouse | Touch screen |
|---|---|---|
| Walk | Hold **right mouse button** (cursor far = run), or WASD / arrows | Drag anywhere |
| Run | Shift | — |
| Look at something | **Left click** | — |
| Chop / mine | **Double-click** a tree or rock (walks there, keeps swinging) | Tap it |
| Backpack / skills | I (or B) / K | Pack / Skills buttons |
| Map (press again to zoom out) | M, Esc closes | Map button |
| Test speed ×8 | T | Fast button |
| Zoom | Mouse wheel | + / − buttons |

Left button interacts and right button walks, as in Ultima Online. Progress saves in the browser. Add `?seed=ember` to the address for a different continent, or `?regrow=30` to make trees and rocks regrow in 30 seconds for testing.

## For developers

Needs Node 22 or newer.

```
npm install
npm test          # world generator checks
npm run build     # makes dist/Waystone.html
npm run map       # renders the whole continent to out/ (needs Python with Pillow)
```

| Folder | What's in it |
|---|---|
| `packages/shared/src/world/` | Continent generator: every tile is a pure function of (seed, x, y) |
| `packages/client/src/` | Phaser game client |
| `content/base/` | Data, not code: `worldgen.json`, `regions.json`, `materials.json` (wood and ore tiers with tint colours), `gathering.json` (what each region's trees and rocks give) |
| `content/rulesets/` | World rules (`classic.json`: regrowth times, carry weight, skill speed, rare-drop and bad-luck dials) |
| `packages/shared/src/rules/` | Skills, gathering, backpack and the content validator, all pure and tested |
| `tools/` | Map renderer, client build |
| `docs/maps/` | Rendered continent maps |

Positions are always in tiles (world units), never screen pixels, so other clients (a Windows app, maybe 3D later) can draw the same world. The plan is one engine with two worlds: Classic (deep, built first) and a gentle Family version, which differ only by ruleset and content files.
