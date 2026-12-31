---
name: loft5-space
description: Author LOFT5 JSON plans in metres, join rooms, orient furniture and edit windows and doors.
---

Use Plan version 1. X goes east, Z south, positive Y up. Angles in degrees, yaw clockwise from north (-Z), furniture fronts +Z at 0. Room at is its minimum X,Z corner. Objects use centre and width,height,depth before a quarter turn. Door at is centre on a shared edge. Leave at least 0.04 m from either jamb to either end, and 0.04 m from furniture to room edges. Windows use exterior walls only, offset from the smaller axis coordinate to the centre along the side. Use unique IDs.

```json
{"id":"flat-01","version":1,"units":"m","height":2.8,"spawn":{"at":[2,3.8],"yaw":0},"rooms":[{"id":"hall","at":[0,0],"size":[4,5]},{"id":"room","at":[0,-4],"size":[4,4]}],"doors":[{"id":"north","between":["hall","room"],"at":[2,0],"width":1.1}],"objects":[{"id":"light","type":"lamp","at":[1,1],"size":[0.42,1.7,0.42],"on":true}],"windows":[{"id":"sky","room":"room","side":"north","offset":2,"width":2.2,"sill":0.83,"height":1.47}]}
```
Validate before building. Use inspect flat.json hall, then edit flat.json light '{"at":[1.25,1.2]}' and walk flat.json. Match position precision to actual measurements. Keep the same IDs and use a new project ID for an independent copy.

Use `style:"residence"` for residential dressing. Keep `seed` fixed for reproducible comparisons and tune `clutter` from 0 to 1. In Studio, plan dimensions in JSON are metres, furniture fields are centimetres and the tracing scale is metres. Review the saved JSON with `validate` and `walk` before replacing a project.
