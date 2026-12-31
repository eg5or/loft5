---
name: loft5-lighting
description: Tune LOFT5 lamps, weather, glazing, exposure, bloom, volumetric light and floor reflections.
---

Use an exterior window with its own id, room, side, offset, width, sill and height. Start at hour 15.5 with a west window. Test clear, rain and snow at day and night. A lamp starts lit only if on is true. Switch lights through the centre ray. Use view.configure({hour:21,weather:'rain',muted:false}) from a user gesture for local ambience.

Keep the actual floor tagged surface floor. A second full-floor decorative plane masks reflections. Set a distinct object beyond an open door, sample the same camera after closing it and compare with reflections:false. Inspect floor edges while turning. Exposure, bloom and volume can be toggled independently. In diagnose compare each delta at fixed resolution. Check actual day and night images before changing global exposure.

For sun shadows use `style:"residence"` and windows. Keep light sources and occluders available for shadow and reflection passes. Check lighting across a doorway in the day and after sunset. See docs/lighting.md and tests/effects-atmosphere.test.mjs.
