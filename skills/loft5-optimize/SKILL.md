---
name: loft5-optimize
description: Profile frame times, texture budgets, repeated meshes, reflections and light cost in a LOFT5 project.
---

Use diagnose scene.json report-a and repeat in a fresh directory at the same viewport and renderer. Save the original first. optimize scene.json compact.json normalizes repeated colour spellings and defaults and minifies data. This does not simplify geometry. Run walk compact.json report-a/report.json to check regressions.

Check draw calls, triangles, active lights, texture counts and individual effect deltas. Compare high/medium/low by view.configure, then restore auto. Repeated static geometry may be instanced within a zone. Keep interactive nodes independent. Distinguish cold shader and upload time from steady motion. Ignore idle caps, background time and software renderers when claiming device FPS. Compare identical views and keep a rollback scene.

Use `view.stats()` for actual buffer width and height. For a 4K desktop trial configure `{quality:'high',resolution:'native'}` and verify the buffer. Compare `node tools/residence-bench.mjs` with `--full` as the control per docs/bench.md. To check a static snapshot use `pack scene.json new-dir high` per docs/pack.md. Meshopt geometry is lossless, KTX2 texture variants can lose detail. The pack leaves the player unchanged.

In a source checkout, compare `node tools/residence-bench.mjs --native --sizes 1920x1080,3840x2160 --steps 20` before and after. Repeat with `--weather rain`. Compare p95, calls, textures and triangles at identical settings. A refresh-rate cap can hide added cost. Measure the first turns separately with `node tools/arrival-check.mjs --frames 150` using the same backend. Keep the reusable indexed bevels, one print atlas per scene, one shadow batch and one visible plume batch. Measure vertex storage as well as triangles.
