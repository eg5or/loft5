# LOFT5

Use skills/loft5/SKILL.md for authoring spaces. A change to an apartment normally belongs in a plan or in demo dressing. Keep examples independent of private projects. Never ship identity, server settings, private floor plans or unlicensed assets.

The public entry is src/index.ts. The pure compiler and collision model work under Node without DOM globals. Keep world units in metres and reuse the same bounds for rendering and movement. For every behaviour change, add or adjust a test in tests/. Run npm run check and test both sample scenes. Check keyboard focus, touch input, scene switching and disposal after control changes. Keep the CLI summary short, structured and independent of browser code.

## Keep agent skills current

For every LOFT5 change, review the affected guidance in `skills/loft5*/SKILL.md` before calling it done. Update the relevant skills and runnable examples alongside changes to behaviour, authoring, defaults, limits or workflows. Check the main skill's topic routing. For internal changes with no impact on guidance, report what you checked and why the existing guidance still applies.

Run the skill examples with `node --test tests/skills.test.mjs` after building. Keep new runnable plan examples in fenced JSON blocks so the suite can validate and walk them. Before a release, verify that the package contains the reviewed skills, check the installed entry point if present and preserve private overrides outside the repository. State which skills changed and what was checked.
