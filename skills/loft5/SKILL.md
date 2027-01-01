---
name: loft5
description: Build, edit and test first-person 3D spaces with LOFT5. Use for LOFT5, «собери квартиру по плану», or new walkable web interiors with controls, reusable physics, props and lights.
---

Set LOFT5_HOME to the engine checkout. Use Node 22.12+ and run `npm ci` and `npm run build` there on first use. Call `node "$LOFT5_HOME/bin/loft5.mjs"` from the scene project with the arguments below. Give each private scene its own directory and a unique plan.id.

Choose one start.

- For a room list with an approximate area use compose BRIEF.json NEW.json with examples/capture/brief-80.json as a reference. Check warnings, then audit NEW.json.
- For a furnished example use `create scene.json residence` or `create scene.json atelier`. For a small studio use `create scene.json`.
- For real measurements start with `capture --help` and the reconstruct guide. Confirm dimensions and keep estimates in separate notes.
- For visual editing run `npm run build:demo` in the engine, open `demo-dist/Studio.html`, and import the plan or trace an image. Save the editable JSON before exporting a walk.

Load only the relevant guide under `$LOFT5_HOME/skills/loft5-<topic>/SKILL.md`.

- architect for complex geometry, interior for short briefs, photorealism for scene fidelity.
- twin for simulated states, smart-home for a separate private adapter, qa for acceptance, migrate for existing projects.
- space for coordinates, room layout, doors, windows and edits.
- reconstruct for measured outlines, plans, photos and uncertainty.
- assets or materials for models, physical finishes and scale.
- lighting for time, weather and reflection checks.
- interactions or character for furniture, props, locomotion and grips.
- optimize for frame budgets, inspect for diagnosis and regression checks.

For a tentative layout run `loft5 furnish FILE OUT.json ROOM PRESET` once per room. Use the room ID and one of `living`, `office`, `bedroom`, `kitchen` or `bath`. Review skipped items and run `walk OUT.json` after the quick passage check. Keep the input for undo. Treat placements as estimates.

MCP supports a read-only `suggest_layout` with `room` and `role`. To apply one group, call `furnish_room` with the same inputs and current `revision`.

Run `validate scene.json` then `inspect scene.json`. Request only the relevant room or object with `inspect scene.json ID` and one group with `catalog sofa` or `catalog plant`. For an existing scene use `walk scene.json > before.json` with a fresh output name. Apply `edit scene.json ID PATCH_JSON`, run `walk scene.json before.json > after.json` and inspect `ok`, `issues` and `comparison` before reading any inventory. Run `walk scene.json` for new plans. If MCP is bound to the project, prefer scene_info → inspect_item → edit_item with the current revision → snapshot.

Resolve diagnostics and use `build scene.json walk.html` with a fresh filename. Preview binds to loopback. Keep photos, plans and reports private. CLI HTML includes metadata. Studio HTML removes custom IDs and book text but retains the layout and dimensions. Do not send space data to external tools unless authorised. Report measured results, remaining guesses and platform limits.

Use the 1.x exports and CLI in the installed engine. See docs/release-1.md for upgrade and acceptance. Use a separate measured utility file with source and uncertainty. Studio device bindings are private read-only files. Never infer a home from a nearby project or connect to live devices merely to preview a scene.

For furnished close-ups, start with the photorealism guide's runnable plan. Use interior for surface dressing, materials for grain and wear, interactions for movable props and lighting for contact shadows and steam.

When changing LOFT5 itself, review the affected topic skills every time. Update changed behaviour, defaults, examples and limits in the same patch. After building, run `node --test tests/skills.test.mjs` in the checkout. Verify installed guidance separately, preserving local additions. Report the skills checked or updated with the result.
