---
name: loft5-optimize
description: Profile frame times, texture budgets, repeated meshes, reflections and light cost in a LOFT5 project.
---

Use diagnose scene.json report-a and repeat in a fresh directory at the same viewport and renderer. Save the original first. optimize scene.json compact.json normalizes repeated colour spellings and defaults and minifies data. This does not simplify geometry. Run walk compact.json report-a/report.json to check regressions.

Check draw calls, triangles, active lights, texture counts and individual effect deltas. Compare high/medium/low by view.configure, then restore auto. Repeated static geometry may be instanced within a zone. Keep interactive nodes independent. Distinguish cold shader and upload time from steady motion. Ignore idle caps, background time and software renderers when claiming device FPS. Compare identical views and keep a rollback scene.
