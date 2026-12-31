import * as T from 'three'
import { footprint, type Bounds } from './layout.js'
import type { World } from './world.js'
import type { Furniture } from './types.js'

const { smoothstep, clamp } = T.MathUtils

// Reconstruct the socket from the animated geometry, not the mouse ray.
// The world can be used headless, so no search by material or mesh name.
export function socketPoint(w: World, id: string, hit: T.Vector3, point: T.Vector3) {
  const door = w.doors.find((d) => d.id === id)
  if (door) {
    const [x, z] = door.at
    const alongX = door.alongX
    const side = (alongX ? w.position.z - z : w.position.x - x) >= 0 ? 1 : -1
    const width = alongX ? door.bounds.width : door.bounds.depth
    const handle = -door.width * 0.5 + width * (1 - 0.085 / door.width)
    // When the leaf fully retracts, press the fixed brass control on the jamb.
    const exposed = smoothstep(width, 0, 0.13)
    const offset = T.MathUtils.lerp(-0.5 * door.width - 0.031, handle, exposed)
    const depth = side * T.MathUtils.lerp(0.062, 0.051, exposed)
    return point.set(x + (alongX ? offset : depth), 1.1 - 0.02 * exposed, z + (alongX ? depth : offset))
  }
  const drawer = w.drawers.find((row) => row.id === id)
  const fridge = w.devices.stations.get(id)
  const o = drawer?.o ?? (fridge?.kind === 'fridge' ? fridge.o : undefined)
  if (!o) return point.copy(hit)
  const [x, z] = o.at,
    [width, height, depth] = o.size
  const yaw = (-(o.yaw ?? 0) * Math.PI) / 180
  const c = Math.cos(yaw),
    s = Math.sin(yaw)
  let u = 0,
    v = 0,
    y = 0
  if (drawer) {
    const residential = w.plan.style === 'residence' || !!o.asset
    v =
      (residential ? depth * 0.518 + 0.019 : depth * 0.5 + 0.055) +
      depth * 0.74 * smoothstep(drawer.progress, 0, 1)
    y = height * (residential ? 0.746 : 0.76)
  } else if (fridge) {
    const side = (hit.x - x) * c - (hit.z - z) * s > 0 ? 1 : -1
    const angle = smoothstep(fridge.progress, 0, 1) * 1.52
    u = side * (width * (0.493 - 0.424 * Math.cos(angle)) + depth * 0.072 * Math.sin(angle))
    v = depth * (0.41 + 0.072 * Math.cos(angle)) + width * 0.424 * Math.sin(angle)
    y = clamp(hit.y, height * 0.32, height * 0.69)
  }
  return point.set(x + u * c + (v + 0.006) * s, y, z + (v + 0.006) * c - u * s)
}

type Envelope = { bounds: Bounds; top: number; bottom: number; furniture?: Furniture }

// Conservative near-body contacts. Capture nearby solids once per pose and
// reuse them for both wrists, shoulders, elbows and knees. Skip treads,
// which the vertical foot solver probes independently.
export function bodyContacts(world: World) {
  const solids: Envelope[] = []
  for (const b of world.walls) solids.push({ bounds: b, top: world.plan.height, bottom: b.bottom })
  for (const d of world.doors) solids.push({ bounds: d.bounds, top: d.height, bottom: 0 })
  for (const o of world.plan.objects) {
    if (o.type === 'stairs' || o.climbable) continue
    solids.push({ bounds: footprint(o), top: o.size[1], bottom: 0, furniture: o })
  }
  for (const d of world.drawers)
    solids.push({ bounds: d.bounds, top: d.o.size[1] * 0.92, bottom: d.o.size[1] * 0.57 })
  for (const q of world.devices.stations.values())
    if (q.kind === 'fridge') solids.push({ bounds: q.bounds, top: q.o.size[1], bottom: 0 })
  const near: Envelope[] = []
  let x = 0,
    y = 0,
    z = 0,
    c = 1,
    s = 0
  function begin(px: number, py: number, pz: number, yaw: number) {
    x = px
    y = py
    z = pz
    c = Math.cos(yaw)
    s = Math.sin(yaw)
    near.length = 0
    for (const solid of solids) {
      const q = solid.bounds,
        o = solid.furniture
      if (o) {
        if (o.id === world.player.seat) continue
        q.x = o.at[0]
        q.z = o.at[1]
      }
      if (q.width <= 0 || q.depth <= 0 || y > solid.top + 0.1 || y + 2.25 < solid.bottom) continue
      if (Math.abs(x - q.x) < q.width * 0.5 + 1 && Math.abs(z - q.z) < q.depth * 0.5 + 1) near.push(solid)
    }
  }
  function avoid(p: T.Vector3, r: number, project = true) {
    const px = x + c * p.x - s * p.z,
      pz = z + s * p.x + c * p.z
    let dx = 0,
      dy = 0,
      dz = 0
    for (const q of near) {
      const sy = y + p.y + dy
      const top = q.top + r - sy
      if (top <= 0 || sy <= q.bottom - r) continue
      const b = q.bounds,
        a = px + dx - b.x,
        e = pz + dz - b.z
      const ux = x - b.x,
        uz = z - b.z
      const ax = b.width * 0.5 + r - Math.abs(a),
        az = b.depth * 0.5 + r - Math.abs(e)
      if (ax <= 0 || az <= 0) {
        // A rapid turn can put both endpoints of a limb outside a thin
        // partition. Test where the segment crosses its centre plane too.
        if (
          ax <= 0 &&
          ux * a < 0 &&
          Math.abs(ux) > b.width * 0.5 &&
          Math.abs(uz + ((e - uz) * ux) / (ux - a)) < b.depth * 0.5 + r
        )
          dx += Math.sign(ux) * (b.width * 0.5 + r) - a
        else if (
          az <= 0 &&
          uz * e < 0 &&
          Math.abs(uz) > b.depth * 0.5 &&
          Math.abs(ux + ((a - ux) * uz) / (uz - e)) < b.width * 0.5 + r
        )
          dz += Math.sign(uz) * (b.depth * 0.5 + r) - e
        continue
      }
      if (sy >= q.top - 0.06 && top < Math.min(ax, az)) dy += top
      else {
        // A thin sliding leaf may be closer on the opposite side.
        // Always keep a limb in the same half-space as the root.
        const sx = Math.abs(ux) >= b.width * 0.5 ? Math.sign(ux) : Math.sign(a) || 1
        const sz = Math.abs(uz) >= b.depth * 0.5 ? Math.sign(uz) : Math.sign(e) || 1
        const moveX = sx * (b.width * 0.5 + r) - a,
          moveZ = sz * (b.depth * 0.5 + r) - e
        if (Math.abs(moveX) < Math.abs(moveZ)) dx += moveX
        else dz += moveZ
      }
    }
    if (project) {
      p.x += c * dx + s * dz
      p.y += dy
      p.z += c * dz - s * dx
    }
    return dx * dx + dy * dy + dz * dz
  }
  return { begin, avoid }
}
export type BodyContacts = ReturnType<typeof bodyContacts>
