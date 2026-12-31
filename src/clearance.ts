import * as T from 'three'
import { footprint } from './layout.js'
import { propBox } from './furniture.js'
import type { World } from './world.js'

// Sweep the oriented prop's projected bounds from the eyes, before fitting the wrists.
// A thin panel may lie entirely between those endpoints.
export function carryClearance(world: World, eye: T.Vector3) {
  const fixed = world.plan.objects.map((o) => ({ o, b: footprint(o) }))
  const matrix = new T.Matrix4(),
    half = new T.Vector3(),
    v = new T.Vector3()
  return (pos: T.Vector3, rotation: T.Quaternion) => {
    const held = world.player.held
    if (!held) return
    const [w, h, d] = held.size
    const a = matrix.makeRotationFromQuaternion(rotation).elements
    function radius(i: number) {
      return (Math.abs(a[i]) * w + Math.abs(a[i + 4]) * h + Math.abs(a[i + 8]) * d) * 0.5
    }
    half.set(radius(0), radius(1), radius(2))
    v.subVectors(pos, eye)
    let t = 1
    function cut(x: number, z: number, width: number, depth: number, top: number, bottom = 0, yaw = 0) {
      if (width <= 0 || depth <= 0) return
      let lo = 0,
        hi = t
      function axis(from: number, delta: number, l: number, r: number) {
        if (Math.abs(delta) < 1e-8) return from >= l && from <= r
        const u = (l - from) / delta,
          q = (r - from) / delta
        lo = Math.max(lo, Math.min(u, q))
        hi = Math.min(hi, Math.max(u, q))
        return lo <= hi
      }
      const c = Math.cos(yaw),
        s = Math.sin(yaw),
        u = eye.x - x,
        w = eye.z - z
      const ex = width / 2 + Math.abs(c) * half.x + Math.abs(s) * half.z + 0.014,
        ez = depth / 2 + Math.abs(s) * half.x + Math.abs(c) * half.z + 0.014
      if (
        !axis(c * u - s * w, c * v.x - s * v.z, -ex, ex) ||
        !axis(s * u + c * w, s * v.x + c * v.z, -ez, ez) ||
        !axis(eye.y, v.y, bottom - half.y, top + half.y)
      )
        return
      if (lo <= 1e-6 && hi < t) return
      t = Math.min(t, lo)
    }
    for (const b of world.walls) cut(b.x, b.z, b.width, b.depth, world.plan.height, b.bottom, b.angle)
    for (const q of world.structure.pieces) cut(q.x, q.z, q.width, q.depth, q.top, q.base, q.yaw)
    for (const { bounds: b, height } of world.doors) cut(b.x, b.z, b.width, b.depth, height)
    for (const { o, b } of fixed) {
      if (o.id === world.player.seat) continue
      b.x = o.at[0]
      b.z = o.at[1]
      cut(b.x, b.z, b.width, b.depth, (o.base ?? 0) + o.size[1], o.base)
    }
    for (const { bounds: b, o } of world.drawers)
      cut(b.x, b.z, b.width, b.depth, o.size[1] * 0.92, o.size[1] * 0.57)
    for (const s of world.devices.stations.values()) {
      if (s.kind !== 'fridge' || s.progress === 0) continue
      const b = s.bounds
      cut(b.x, b.z, b.width, b.depth, s.o.size[1])
    }
    for (const p of world.props) {
      if (p === held || p.broken || p.moving || Math.abs(p.x - eye.x) > 1.4 || Math.abs(p.z - eye.z) > 1.4)
        continue
      const b = propBox(p)
      cut(p.x, p.z, b.width, b.depth, p.y + b.height / 2, p.y - b.height / 2)
    }
    if (t < 1) {
      pos.x = eye.x + v.x * t
      pos.z = eye.z + v.z * t
      // Fold down against an obstruction instead of retracting into the near plane.
      const tuck = eye.y - half.y - 0.114
      pos.y = v.y < -0.3 ? Math.max(eye.y + v.y * t, pos.y) : Math.min(tuck, pos.y)
      if (Math.abs(pos.x - eye.x) < half.x + 0.072 && Math.abs(pos.z - eye.z) < half.z + 0.072)
        pos.y = Math.min(tuck, pos.y)
    }
    pos.y = T.MathUtils.clamp(pos.y, half.y + 0.005, world.plan.height - half.y - 0.005)
  }
}
