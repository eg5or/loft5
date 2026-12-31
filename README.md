# LOFT5

[По-русски](README.ru.md)　·　**[Enter the apartment](https://eg5or.github.io/loft5/LOFT5.html)**　·　[Open Studio](https://eg5or.github.io/loft5/Studio.html)　·　[Download offline ZIP](https://github.com/eg5or/loft5/releases/download/v1.0.2/LOFT5-offline-1.0.2.zip)

Build an interactive first-person space from a JSON floor plan. One plan defines walls, doorways, collisions and objects. Share the walkthrough as a single HTML file. Built with TypeScript, Three.js and Rapier.

[![Residence 01 at sunset in LOFT5](https://raw.githubusercontent.com/eg5or/loft5/v1.0.2/site/media/cover.jpg)](https://eg5or.github.io/loft5/)

**Try this first.** Walk to the coffee table with WASD. Aim at the camera, press **E** to pick it up, then **F** to take a photo. Turn on the TV to see your shot. On a phone, use the left pad and swipe to look around.

| Try | Open |
| --- | --- |
| Explore a furnished apartment or a workshop | [Residence & Atelier](https://eg5or.github.io/loft5/LOFT5.html) |
| Edit a layout and export a walkthrough | [Studio · Russian UI](https://eg5or.github.io/loft5/Studio.html) |
| Walk upstairs and take the lift back down | [Gallery](https://eg5or.github.io/loft5/Architecture.html) |
| Experiment with lighting on simulated devices | [Twin](https://eg5or.github.io/loft5/Twin.html) |

Visitors need WebGL 2. For offline use, unzip the download and open **LOFT5.html**. Developers can use Node.js 22.12+ with the source checkout or [install the release tarball](https://github.com/eg5or/loft5/releases/download/v1.0.2/loft5-1.0.2.tgz). The package includes a CLI, a local MCP server and [17 agent guides](skills/loft5/SKILL.md).

[Install and upgrade](docs/release-1.md) · [Engineering layers](docs/utilities.md) · [Agent comparison](docs/trial.md) · [Terms](LICENSE) · [Third-party notices](THIRD_PARTY.md)

## Try it

```sh
git clone https://github.com/eg5or/loft5.git
cd loft5
npm ci
npm run build:demo
```

- Open `demo-dist/LOFT5.html` for [Residence 01](examples/residence.json). Pick up the camera on the coffee table, take a photo with **F** and switch on the TV to see it. In [Atelier 01](docs/atelier.md), start the 3D printer and pause it midway.
- Open `demo-dist/Studio.html` to edit a plan. Choose **Обмер по схеме → Пример на 40 м² → Открыть в Studio**. Furnish the three rooms and try **Прогулка**. Save the editable JSON before downloading a standalone HTML walk.
- For live edits run `npm run dev`. Open the root for the showcase or `/studio.html` for the editor. The showcase adds a map and [custom decor](examples/dress.ts) in the simpler scenes.

| Controls | Action |
| --- | --- |
| Click, mouse, Esc | Focus, look, release. Drag if the browser blocks pointer lock |
| WASD, Shift, Space | Walk, run, jump or stand up |
| Hold C or Ctrl | Crouch. Prefer C while walking to avoid browser shortcuts |
| E or click | Use the centred target, including lamps, seats, doors and drawers |
| F | Activate the item in hand, e.g. take a photo, turn a page or unseal a bottle |
| R, mouse, R | Enter inspection, rotate the object, return to carrying |
| G, Q, P | Place, drop, throw |

Use the left pad on touch devices. Swipe to look and tap with the dot on the desired item. The circular arrow in the showcase returns to the entrance. Restore the original layout in settings to clear local progress.

## Build a space

Rebuild after source changes with `npm run build`. From the engine root, use new output names for each run.

```sh
mkdir -p local
node bin/loft5.mjs create local/home.json residence
node bin/loft5.mjs catalog sofa
node bin/loft5.mjs inspect local/home.json living
node bin/loft5.mjs edit local/home.json arco '{"color":"#b5794b"}'
node bin/loft5.mjs validate local/home.json
node bin/loft5.mjs walk local/home.json > local/before.json
node bin/loft5.mjs optimize local/home.json local/compact.json
node bin/loft5.mjs walk local/compact.json local/before.json > local/after.json
node bin/loft5.mjs build local/compact.json local/home.html
node bin/loft5.mjs preview local/home.json
```

`create` starts a project with an independent save ID. Choose `residence`, `atelier`, `apartment`, `courtyard`, `reading` or the default `studio`. `init` also starts from `studio`. `import SOURCE OUT.json` accepts measured LOFT5 JSON in m/cm/mm or extracts a plan from a LOFT5 HTML export. `edit` validates one item before replacing the plan. `optimize` normalizes defaults and minifies JSON without simplifying geometry. Preview binds to loopback until Ctrl+C.

Start with [a minimal plan](skills/loft5-space/SKILL.md). X points east, Z south and Y up. Use metres, the room's northwest corner, each item's floor centre and the bottom face for `props[].y`. Give independent spaces distinct project IDs.

For a drawing, use [Capture](docs/capture.md). Run `npx playwright install chromium` once, then try the included calibration. Review the scale and warnings in `local/flat/evidence.json` and open `local/flat/plan.json` in Studio.

```sh
node bin/loft5.mjs capture plan examples/capture/rooms.svg local/flat examples/capture/calibration.json
node bin/loft5.mjs validate local/flat/plan.json
```

## Agents and diagnostics

Start at [the main skill](skills/loft5/SKILL.md) and open only the relevant one of sixteen topic guides. Set `LOFT5_HOME` to the absolute checkout path. To connect an MCP client over local stdio, replace both absolute paths below.

```json
{"mcpServers":{"loft5":{"command":"node","args":["/path/to/loft5/bin/loft5.mjs","mcp","/path/to/project/home.json"]}}}
```

One server instance works on one plan. Read `scene_info`, select with `inspect_item`, supply the current revision to `edit_item` and review a `snapshot`. Re-read after a revision conflict.

To preview a furniture group, call `suggest_layout` with `room` and a `role` of `living`, `bedroom`, `office`, `kitchen` or `bath`. Review the proposed items and omissions. Call `furnish_room` with the same arguments and the returned `revision` to apply the group. Use `loft5 furnish plan.json office.json room-1 office` for a new file.

```sh
npx playwright install chromium
npm run test:browser
node tools/studio-check.mjs
node bin/loft5.mjs diagnose local/home.json local/check-01 local/before.json
```

`walk` searches a 10 cm grid up to 75,000 nodes. Check borderline gaps manually. `diagnose` writes PNGs, a lifecycle check and a report including seven isolated effect comparisons at 960×540. On macOS, set `LOFT5_ANGLE=metal` for a second run with Metal. Compare `profile.backend`, camera and device. Intervals include display sync. Small negative deltas may be noise. The visual metric measures how many pixels changed and the geometry byte count covers only part of GPU memory.

## Embed with a bundler

```ts
import { mount, readPlan } from './dist/index.js'
import source from './examples/residence.json'

const plan = readPlan(JSON.stringify(source))
const view = mount(document.querySelector<HTMLElement>('#stage')!, plan, { quality: 'auto' })
view.configure({ hour: 19, weather: 'rain' })
// On navigation or replacement call view.dispose().
```

Use a container with nonzero width and height. See [types](src/types.ts) for controls and callbacks. In Node use `compile(plan)`. The world's `move(dx,dz)` takes displacements in metres. The runtime's `move(forward,right)` sets speeds in metres per second. Check the boolean returned by `view.world.relocate(id,x,z)` when moving furniture. [Local state](docs/persistence.md) uses `plan.id` or `storageKey` in localStorage. Pass `storageKey: false` to disable it. Use preview on a fixed port if file URL storage is restricted.

## Scope

- **0.2** adds a procedural avatar, regrips, seating, stairs, drawers and movable props. Rapier initializes on first pickup and uses a 1/120 s step and continuous collision detection. Unusual prop shapes may require grip adjustment.
- **0.3** adds materials, floor reflections, indirect lighting, contact shadows, exposure, bloom, light shafts, weather, local audio and automatic quality. The renderer budgets three direct lamps overall and one primary shaft per room.
- **0.4** adds the CLI, MCP, agent guides and browser diagnostics.
- **0.5** adds [parametric furniture](docs/collection.md), 90 material variants and [interactive devices](docs/devices.md). Query one group with `catalog kitchen` or list finishes with `catalog materials`.
- **0.6** adds calibrated tracing, RoomPlan JSON and ASCII DXF import, local photo and video review. PDF needs Poppler and video needs FFmpeg. Verify estimates against measurements.
- **0.7** adds [Studio](docs/studio.md) with a 2D plan, orbital 3D view, walk mode and undo. Walk mode leaves the editable plan unchanged.
- **0.8** adds [lighting and atmosphere](docs/lighting.md), [hand contacts](docs/contacts.md), door-based visibility and [asset packing](docs/pack.md).
- **0.9**. In demo-dist open Twin.html for the [offline twin](docs/twin.md) or Architecture.html for a [mezzanine with stairs and a lift](docs/architecture.md). [Building](docs/building.md) connects independent plans. For optional precomputed textures use `preloadFinishes`. Packed geometry remains a separate snapshot. [WebGPU comparison](docs/backend.md).
- [Author from a brief](docs/agent.md) with `node bin/loft5.mjs compose examples/capture/brief-80.json concept.json`. Check placement omissions and run `node bin/loft5.mjs audit concept.json`.


The [render budget](docs/bench.md) defaults to at most 1920×1080 on desktop and 1280×720 with a coarse pointer. For up to 3840×2160 on desktop choose **High** and **Up to 4K**. In code use `view.configure({ quality: 'high', resolution: 'native' })`. Check `view.stats()` for the actual buffer size. Use polygonal outlines inside each room rectangle. Windows and doors attach to straight outer edges of those rectangles. Custom GLBs require project code.

## Privacy and licensing

Keep measurements and photos outside the repository. JSON and CLI-built HTML retain the plan and its metadata. Studio’s HTML export replaces IDs and removes custom book text and extra metadata. **Dimensions and layout remain visible.** Review any copy before sharing. No distribution license has been granted for the original code. Standalone exports include the Three.js and Rapier licenses.
