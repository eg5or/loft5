---
name: loft5-migrate
description: Migrate an existing Three.js room to a parallel LOFT5 scene with rollback and save checks.
---

Work on a separate local copy. Extract coordinate axes, room dimensions, collision footprints and anchors from the donor. Mark approximations such as rotations rounded to quarter turns. Keep gameplay-specific code in the host. Preserve old save keys. Use matching camera shots, lighting and test paths. Compare first frame, motion, interactions and reset. Keep the existing deployment intact until separately authorised.
