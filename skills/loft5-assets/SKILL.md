---
name: loft5-assets
description: Prepare measured object envelopes and procedural models for LOFT5 plans and Three.js extensions.
---

Choose a measured primitive first. Fixed objects support sofa, table, shelf, cabinet, box, stairs and lamp. Loose props use mug, bottle, book, camera, crate or box. Verify world units and forward direction in skills/loft5-space. Place the pivot at the floor centre for furniture and geometric centre for loose geometry. The prop plan y is the bottom face. The physical and visual bounds must match after rotations.

For a custom GLB, check rights, bounding box, scale, texture sizes and normals. Attach the loaded mesh to a named runtime furniture group in custom TypeScript. Keep the collider envelope in JSON. Use CLI import for plans and exported HTML. Add a bundling path for any external dependencies before promising an offline export. Use tests for collision and pick visibility and verify disposal. Keep owner-specific dressing in its own project.

Use `catalog sofa`, `catalog kitchen` or `catalog plant` to get a model's asset, type and nominal size. Copy these fields to `objects` with a unique id and at. Match proportions in docs/collection.md. Separate visual clutter from props that must respond to a pickup.

Use assets prop.camera or assets appliance for behaviour and size. Instantiate a new item with instantiate(asset, id, [x,z]). Keep external model rights, variants and paths in a separate local manifest checked with library MANIFEST.json. The index never imports or redistributes private resources.

For book, camera, mug and bottle artwork, use the shared ink sheet in src/prop-detail.ts. Preserve UV seams, the clear atlas gutter, the original grip frame and the bottle cap and mug interior child indices. When adding static furniture details, prefer a material batch with a bounded viewing distance. Register a local support footprint for the contact pass if the detail rests on a surface. Verify packing and visibility in tests/still-life.test.mjs and tests/prop-detail.test.mjs.
