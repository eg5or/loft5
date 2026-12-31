# LOFT5

Use skills/loft5/SKILL.md for authoring spaces. A change to an apartment normally belongs in a plan or in demo dressing. Keep examples independent of private projects. Never ship identity, server settings, private floor plans or unlicensed assets.

The public entry is src/index.ts. The pure compiler and collision model work under Node without DOM globals. Keep world units in metres and reuse the same bounds for rendering and movement. For every behaviour change, add or adjust a test in tests/. Run npm run check and test both sample scenes. Check keyboard focus, touch input, scene switching and disposal after control changes. Keep the CLI summary short, structured and independent of browser code.
