---
name: loft5
description: Create, change, validate or export interactive first-person spaces from a floor plan with LOFT5. Use for LOFT5, «собери квартиру по плану», or a new walkable web interior when reusable controls, doors, lighting and collision are wanted.
---

Locate an existing LOFT5 checkout using the project instructions or LOFT5_HOME. Also check ~/projects/loft5. In that checkout use Node 22.12+ and run npm ci and npm run build on first use. Call node "$LOFT5_HOME/bin/loft5.mjs" from the target project's folder. Use absolute paths for this variable. Keep the user's plan, photos and exports in their own project. Do not copy private scenes into the engine or a shared example.

1. Begin with the measured outline. Convert dimensions to metres. Confirm scale against a known length. Mark guesses separately, especially hidden walls and camera heights. The alpha accepts hand-authored JSON. Plan, photos and video are reference material.
2. Run init my.json once for a two-room sample, or write this minimal plan directly. For an existing file use inspect my.json [ID] to retrieve only the relevant room, door or object.
3. Edit data first. Validate with validate my.json. Fix diagnostics at their field paths and rerun. Walk the route twice, including a closed door, a lamp and a narrow gap.
4. Run build my.json walk.html for a self-contained export (use a new path), or preview my.json for an ephemeral loopback server. Stop only the preview you started. Report what actually worked and what still needs measurement.

```json
{"version":1,"units":"m","height":2.8,"spawn":{"at":[2,3.8],"yaw":0},"rooms":[{"id":"hall","at":[0,0],"size":[4,5]},{"id":"room","at":[0,-4],"size":[4,4]}],"doors":[{"id":"north","between":["hall","room"],"at":[2,0],"width":1.1}],"objects":[{"id":"light","type":"lamp","at":[1,1],"size":[0.42,1.7,0.42],"on":true}]}
```

X points east, Z south. Room at is its north-west corner, size is width/depth. Rooms meet at edges. Set the door centre exactly on the shared edge. Leave at least 0.04 m from each jamb to the corresponding end of the shared edge. Doors may start open. Keep furniture at least 0.04 m inside the room. Object at is the footprint centre, size is width/height/depth. Types are table, sofa, lamp, shelf and box. Object yaw is 0, 90, 180 or 270. Spawn yaw is clockwise from north, optional pitch in degrees. Use unique IDs. Colours are #rrggbb. Apply wall/floor to rooms, color to objects. Preserve ids across edits.

Focus the view with a click. WASD moves, Shift runs, E or click uses the centred target, Esc releases. On touch use the pad, swipe to look, tap to interact. Detailed decor in the two showcase scenes is custom. Full-body IK, moving props and automatic scan import remain future work.
