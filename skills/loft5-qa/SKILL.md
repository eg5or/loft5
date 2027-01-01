---
name: loft5-qa
description: Check LOFT5 regressions in navigation, proportions, physical contacts, lighting and startup.
---

Run audit FILE for a compact asset and traversal report. Use walk FILE BASELINE for a comparison. Local MCP audit_scene gives dimensions and visual warnings, not a walk. Compare diagnose room frames with fixed lighting. Exercise a door, drawer, sit, stand, held object rotation and steps. Check immediate turns at cold launch, a background/foreground cycle and repeated mount/dispose. Separate actual device data from viewport emulation.

For engine changes run `node --test tests/skills.test.mjs` after building to exercise plans embedded in the guides. For furnished close-ups, compare clutter 0 and 0.68, approach and leave a desk, relocate it and toggle the light. Check both sides of the detail visibility threshold. Verify that only intended items intercept the centre ray. Exercise volume off, reduced motion and a cool or empty mug.
