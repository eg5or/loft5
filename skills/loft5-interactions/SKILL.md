---
name: loft5-interactions
description: Author and verify seating, opening drawers, grabbing, inspecting, placing or throwing LOFT5 items.
---

Use a sofa for seating, cabinet for an independently sliding drawer, table or box for a support, stairs for a flight and lamp for a switch. Leave room in front of drawers and seats. Move runtime furniture with view.world.relocate(id,x,z) and check the returned boolean. Avoid teleporting a mesh apart from its collider.

Add a props entry such as {"id":"cup","kind":"mug","at":[2,1.3],"size":[0.13,0.105,0.094],"y":0.76,"mass":0.32}. A table underneath must fully support it at that height. Verify unobstructed access within 1.65 m horizontally. E takes or uses, R toggles rotation mode, G places under the reticle, Q drops and P throws. Test a blocked throw, an occupied surface and re-entry. Keep project ID stable for local persistence. Use storageKey:false for disposable QA worlds.

Use F or `view.action('activate')` for an item in hand. In `style:"residence"`, bottles and mugs hold liquid, books turn pages, cameras shoot and loose boxes become candles. For a plain box set `components.Flammable` to false. See docs/devices.md for explicit components, appliances and plugins. For a custom mount register `printJob(id,45,callback)` in plugins for each `appliance.printer`. Test saving and reset separately per docs/persistence.md.

For hot tea outside residential mode, set `components.LiquidContainer` on a mug to `{"liquid":"tea","volumeML":225}`. See the working example in loft5-photorealism. Steam follows the liquid, fades over three minutes of scene time and disappears beyond 2.55 m, at a steep tilt or after emptying. The visual cooling timer restarts on reload. Water and juice should stay clear of steam. For pickup use an actual prop. Small bundled surface accents are decorative.
