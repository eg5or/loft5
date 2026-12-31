---
name: loft5-reconstruct
description: Translate measurements, photographs and floor-plan references into an approximate walkable LOFT5 scene.
---

Version 0.4 has manual reference interpretation. Request one known dimension if scale is missing, preferably a long exterior edge. Estimate metres per pixel independently in X and Z on a rectified top view. Avoid measurements from oblique video alone. Keep an evidence table outside the exported plan with dimensions, source frame and confidence. Confirm the second scale using a different known span.

Map rooms first, then door centres, exterior windows and levels, then collision envelopes. Represent orthogonal areas by adjacent rectangles. Record unsupported curves and floors explicitly. Convert existing LOFT5 JSON with units mm/cm using import measurements.json normal.json, never by rewriting the original. PDF, photo and video files are reference material and cannot be passed directly to import. Validate before decor. Compare matching camera views with the source locally. Never ship identifiable images or notes in a demo.
