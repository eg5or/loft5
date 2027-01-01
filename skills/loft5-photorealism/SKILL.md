---
name: loft5-photorealism
description: Refine a LOFT5 interior, dress surfaces, tune material wear and compare real-time close-ups without losing frame rate.
---

Save this standalone plan as study.json for a small offline test. The desk gets detail from its asset. The mug is a real movable prop with an explicit tea fill. Keep the desk top and the mug's bottom at the same height.

```json
{
  "id":"study-light", "version":1, "units":"m", "height":2.8, "seed":37, "clutter":0.68,
  "spawn":{"at":[2,3.35],"yaw":0},
  "rooms":[{"id":"study","at":[0,0],"size":[4,4],"floorType":"wood"}],
  "doors":[],
  "windows":[{"id":"west","room":"study","side":"west","offset":1.55,"width":1.8,"sill":0.78,"height":1.6}],
  "objects":[
    {"id":"desk","type":"table","asset":"desk.writer","at":[2,1.3],"size":[2.13,0.77,0.73],"material":"walnut","wear":0.36},
    {"id":"light","type":"lamp","at":[0.56,1.2],"size":[0.4,1.6,0.4],"on":true}
  ],
  "props":[{"id":"tea","kind":"mug","at":[2.6,1.47],"size":[0.13,0.103,0.096],"y":0.77,
    "components":{"LiquidContainer":{"liquid":"tea","volumeML":225}}}]
}
```

Run `validate study.json`, `walk study.json` and `build study.json study.html` with the LOFT5 CLI. Check the desk at arm's length and across the room. Keep seed and IDs fixed when comparing clutter, fabric folds and wear. Compare the same camera at 15.5 and 18.5 hours, then at 21 in rain. Inspect oblique reflections, furniture seams, floor joints and contact under the cup. Move the cup and toggle the lamp. Use lighting to isolate each effect and optimize for frame timings. Report cold start separately from a warmed traversal.
