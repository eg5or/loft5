---
name: loft5-character
description: Work on LOFT5 first-person posture, two-bone IK, body motion, footsteps and shape-specific grips.
---

Start with src/body.ts for gait and joint constraints, src/grip.ts for grip points and src/models.ts for prop geometry. Keep length constraints fixed when solving an unreachable target. Adjust posture, contact points and grip release instead. Test yaw through 360°, pitch from -85° to 85°, transitions between two hands, crouch, jump and landing. Check elbow poles, shoe contacts and the wrist path on both sides.

Use tests/body.test.mjs and tests/living.test.mjs after building. Capture a neutral view and a downward view from the same spawn. Include the mug handle on +X, lens on -Z, book cover on +Y and both edges of a heavy crate. Check steps from the low side, tight spaces and a seated exit. Sound starts only after a gesture.

For handles and reaching use `socketPoint` in src/contacts.ts, docs/contacts.md and tests/contacts.test.mjs. Test partly open drawers and both fridge doors. The `contacts` render flag controls shadows. Character contacts are kinematic.
