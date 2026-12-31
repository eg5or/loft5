# LOFT5

[По-русски](README.ru.md) · Private 0.4.0 · Node.js 22.12+ · WebGL 2

A first-person runtime for measured interiors. One compact JSON plan defines wall cuts, visible door panels, movement bounds and interactive furniture. Agents can inspect a single item, edit it and check the route without reading the whole engine.

## Try it

```sh
npm ci
npm run check
```

Open `demo-dist/LOFT5.html` in a browser. Try picking up the mug from the apartment table and putting it down in another room. In the studio, change the hour, switch on sound and try rain. Run `npm run dev` for live edits. The showcases add a map and [custom decor](examples/dress.ts) outside the base player.

| Controls | Action |
| --- | --- |
| Click, mouse, Esc | Focus, look, release. Drag if the browser blocks pointer lock |
| WASD, Shift, Space | Walk, run, jump or stand up |
| Hold C or Ctrl | Crouch. Prefer C while walking to avoid browser shortcuts |
| E or click | Use the centred target, including lamps, seats, doors and drawers |
| R, mouse, R | Enter inspection, rotate the object, return to carrying |
| G, Q, P | Place, drop, throw |

Use the left pad on touch devices. Swipe to look and tap with the dot on the desired item. The circular arrow in the showcase returns to the entrance. Restore the original layout in settings to clear local progress.

## Build a space

Rebuild after source changes with `npm run build`. From the engine root, use new output names for each run.

```sh
mkdir -p local
node bin/loft5.mjs create local/home.json
node bin/loft5.mjs inspect local/home.json studio
node bin/loft5.mjs edit local/home.json softbox '{"color":"#b5794b"}'
node bin/loft5.mjs validate local/home.json
node bin/loft5.mjs walk local/home.json > local/before.json
node bin/loft5.mjs optimize local/home.json local/compact.json
node bin/loft5.mjs build local/compact.json local/home.html
node bin/loft5.mjs preview local/home.json
```

`create` and `init` copy the studio with an independent save ID. `import SOURCE OUT.json` accepts measured LOFT5 JSON in m/cm/mm or extracts a plan from a LOFT5 HTML export. `edit` validates one item before replacing the plan. `optimize` normalizes defaults and minifies JSON without simplifying geometry. Preview binds to loopback until Ctrl+C.

Start with [a minimal plan](skills/loft5-space/SKILL.md). X points east, Z south and Y up. Use metres, the room's northwest corner, each item's floor centre and the bottom face for `props[].y`. Give independent spaces distinct project IDs.

## Agents and diagnostics

Start at [the main skill](skills/loft5/SKILL.md) and open only the relevant one of nine topic guides. Set `LOFT5_HOME` to the absolute checkout path. To connect an MCP client over local stdio, replace both absolute paths below.

```json
{"mcpServers":{"loft5":{"command":"node","args":["/path/to/loft5/bin/loft5.mjs","mcp","/path/to/project/home.json"]}}}
```

One server instance works on one plan. Read `scene_info`, select with `inspect_item`, supply the current revision to `edit_item` and review a `snapshot`. Re-read after a revision conflict.

```sh
npx playwright install chromium
npm run test:browser
node bin/loft5.mjs diagnose local/home.json local/check-01 local/before.json
```

`walk` searches a 10 cm grid up to 75,000 nodes. Check borderline gaps manually. `diagnose` writes PNGs, a lifecycle check and a report including seven isolated effect comparisons at 960×540. On macOS, set `LOFT5_ANGLE=metal` for a second run with Metal. Compare `profile.backend`, camera and device. Intervals include display sync. Small negative deltas may be noise. The visual metric measures how many pixels changed and the geometry byte count covers only part of GPU memory.

## Embed with a bundler

```ts
import { mount, validate } from './dist/index.js'
import plan from './examples/apartment.json'

const issues = validate(plan)
if (issues.length) throw Error(JSON.stringify(issues))
const view = mount(document.querySelector<HTMLElement>('#stage')!, plan, { quality: 'auto' })
view.configure({ hour: 19, weather: 'rain' })
// On navigation or replacement call view.dispose().
```

Use a container with nonzero width and height. See [types](src/types.ts) for controls and callbacks. In Node use `compile(plan)`. The world's `move(dx,dz)` takes displacements in metres. The runtime's `move(forward,right)` sets speeds in metres per second. Check the boolean returned by `view.world.relocate(id,x,z)` when moving furniture. State uses `plan.id` or `storageKey` in localStorage. Pass `storageKey: false` to disable it. Use preview on a fixed port if file URL storage is restricted.

## Scope

- **0.2** adds a procedural avatar, regrips, seating, stairs, drawers and movable props. Rapier initializes on first pickup and uses a 1/120 s step and continuous collision detection. Unusual prop shapes may require grip adjustment.
- **0.3** adds materials, floor reflections, indirect lighting, contact shadows, exposure, bloom, light shafts, weather, local audio and automatic quality. The renderer budgets three direct lamps and one primary shaft per room.
- **0.4** adds CLI, MCP, skills and browser diagnostics. Plans describe one level of axis-aligned rooms. Photos and videos are manual references. Custom GLBs need project code.

Keep personal plans and images outside the repository. HTML exports include the source plan and metadata. No distribution license has been granted for the original code. Standalone exports include the Three.js and Rapier licenses.
