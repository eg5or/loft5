# LOFT5

[По-русски](README.ru.md) · Private alpha 0.1.0-alpha.1 · Node 22.12+ · WebGL 2

A small first-person runtime for **measured interiors**. An agent edits a JSON plan, gets field-level validation, then exports one offline HTML file. The same geometry drives wall cuts, visible door panels and movement. Examples contain no personal floor plans or server connections.

## Try it

```sh
npm ci
npm run check
```

Open `demo-dist/LOFT5.html` in a browser. Switch between the apartment and the studio. Click to focus, look with the mouse, use WASD, hold Shift to run, aim at a door or lamp and use E or click. Esc releases pointer lock. On touch, steer with the pad, swipe to look, tap to use. For live editing run `npm run dev` on loopback.

## Build a space

```sh
node bin/loft5.mjs init local-plan.json
node bin/loft5.mjs validate local-plan.json
node bin/loft5.mjs inspect local-plan.json studio
node bin/loft5.mjs build local-plan.json walk.html
node bin/loft5.mjs preview examples/reading.json
```

Run `npm run build` after changing the engine. Init copies the studio, build embeds the plan and player. Both refuse to overwrite a file. Preview prints a temporary local URL and stops on Ctrl+C. Inspect without an ID prints counts. Pass a room ID for its adjacent doors and objects or an object ID for its fields. CLI results are JSON. Invalid plans exit with status 1.

Use [the agent skill](skills/loft5/SKILL.md) for a minimal plan and coordinates. Keep private plans in a separate project. The HTML export contains the input data. Share it only where the data itself may go.

## Embed with a bundler

```ts
import { mount, validate } from './src/index.js'
import plan from './examples/apartment.json'

const issues = validate(plan)
if (issues.length) throw Error(JSON.stringify(issues))
const view = mount(document.querySelector<HTMLElement>('#stage')!, plan)
// When replacing the view or navigating away, call view.dispose().
```

Give the container a nonzero width and height. See [types](src/types.ts) for the controls and callbacks. For simulation in Node, import `compile` and `validate` from `./dist/index.js`. Call world.move(dx, dz) with displacements in metres and world.update(seconds) for doors. The browser runtime's move(forward, right) sets speeds in metres per second.

## Scope

- One floor of axis-aligned rooms. Sliding doors, switchable lamps, five basic furniture types, collision, picking, camera motion and a pixel budget. The model is kinematic.
- [Reading room](examples/reading.json) is a third, plain CLI fixture. The two showcase scenes add custom set dressing and a map. These extras live outside the compiler.
- Current input is measured JSON. Full body and hands, movable objects, persistence and reconstruction from scans are future work. There is no backend requirement.
- Private development. No distribution license has been granted for the original code. Three.js retains its [MIT notice](https://github.com/mrdoob/three.js/blob/dev/LICENSE), included in standalone exports.
