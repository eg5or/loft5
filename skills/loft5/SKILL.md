---
name: loft5
description: Build, edit and test first-person 3D spaces with LOFT5. Use for LOFT5, «собери квартиру по плану», or new walkable web interiors with controls, reusable physics, props and lights.
---

Locate the checkout via LOFT5_HOME or ~/projects/loft5. Use Node 22.12+, npm ci and npm run build in the engine on first use. Call node "$LOFT5_HOME/bin/loft5.mjs" from the scene project. Use a separate directory for each private space and a unique plan.id. Keep photos, measured plans, exported HTML and reports with the scene owner. Exports embed the plan including metadata.

Load only the relevant guide under $LOFT5_HOME/skills/loft5-<topic>/SKILL.md.

- space for coordinates, room layout, doors, windows and edits.
- reconstruct for measured outlines, plans, photos and uncertainty.
- assets or materials for models, physical finishes and scale.
- lighting for time, weather and reflection checks.
- interactions or character for furniture, props, locomotion and grips.
- optimize for frame budgets, inspect for diagnosis and regression checks.

Start with create scene.json, validate scene.json and inspect scene.json [ID]. Ask for a single room or item if possible. Use edit scene.json ID PATCH_JSON for a targeted change. Run walk scene.json, resolve diagnostics and build scene.json walk.html to a new file. Preview binds to loopback. If MCP is bound to the project, prefer scene_info → inspect_item → edit_item with the current revision → snapshot. Do not send space data to external tools unless authorised. Report measured results, remaining guesses and platform limits.
