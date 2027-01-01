---
name: loft5-materials
description: Set physical scale, surface texture, wear, finish and matching footstep sound in LOFT5.
---

A room floor is an sRGB #rrggbb tint. floorType wood, concrete or tile selects physical grain, relief, roughness and footsteps. Furniture color is also #rrggbb. Use userData.zone = room.id on custom meshes and a matching surface tag. Read src/effects-bake.ts for the finish table and src/effects-surface.ts for scale and material injection. Measure a real repeat in metres. Avoid stretching one image to cover a non-square floor.

Compare grazing and front light at the same camera. Disable pbr alone to isolate its contribution. Check seams and collisions at furniture feet. Keep surface maps local and licensed. Use muted:false after a gesture and walk across a material boundary. Verify a new surface profile in tests/effects.test.mjs before wiring it to a new enum.

Query `catalog materials` locally. Read only the chosen key, its repeat period and roughness. Set furniture `material` to the key, `wear` within 0–1 and `color` only for an override. The finish library and procedural variants live in src/finishes.ts.

Wood joints, leather pores and mineral veins are procedural. The shared 256 × 256 patina mask varies colour and gloss at a separate physical period. Compare the same furniture at wear 0 and 0.4 in side light before changing colours. Keep material overrides on the furniture. Leave printed loose props to the shared atlas. Rebuild any saved finish pack after changing the generator or the old tile will still win at its packaged density.
