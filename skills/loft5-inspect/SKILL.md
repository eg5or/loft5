---
name: loft5-inspect
description: Run LOFT5 automatic walkthroughs, local screenshot diagnostics and before/after geometry or physics checks.
---

Use validate FILE and inspect FILE ID first. Run walk FILE > before.json. Check ok, issues, accessible, interactions and displacements. Correct the smallest affected item and repeat walk FILE before.json. The path grid is 0.10 m and searches are capped at 75,000 nodes, so inspect borderline gaps manually before moving walls.

Run diagnose FILE NEW_DIR [BASELINE.json] with local Playwright Chromium installed. Review PNG frames, report.json, background resume, collisions and per-effect deltas. The diagnostic renderer uses the runtime plan without bespoke demo decor. Capture the renderer name, viewport and warmed frame count. For a Metal comparison on macOS, prefix the command with LOFT5_ANGLE=metal and check profile.backend. A negative delta on a vsync-limited frame can be timing noise. visual.changedPercent measures pixel differences from the all-off control. A single screenshot cannot prove a route is walkable. MCP snapshot accepts only an optional room, never a path. Keep outputs private and separate from sources.

After `npm run build:demo`, check Studio with `node tools/studio-check.mjs`. Its touch viewport is emulated. For door visibility compare identical poses with `node tools/portal-visual.mjs --scene examples/residence.json`. Repeat on examples/atelier.json.
