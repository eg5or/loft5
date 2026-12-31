import type { World } from './world.js'
import { footprint, inside, type Bounds } from './layout.js'
import { offset, steps, type Loose } from './furniture.js'
import type R from '@dimforge/rapier3d-compat'
type Vector = { x: number; y: number; z: number }
let loaded: Promise<typeof R> | undefined
// Share the WASM module only. Each scene owns a world and can release it separately.
export async function createPhysics(state: World) {
  const R = await (loaded ??= import('@dimforge/rapier3d-compat').then(async (m) => {
    const module = m.default
    await module.init()
    return module
  }))
  const simulation = new R.World({ x: 0, y: -9.81, z: 0 })
  const dt = 1 / 120
  simulation.timestep = dt
  simulation.integrationParameters.maxCcdSubsteps = 3
  const staticBoxes: R.Collider[] = []
  const movingBoxes: Array<() => void> = []
  function box(b: Bounds, y: number, h: number, friction = 0.68) {
    const shape = simulation.createCollider(
      R.ColliderDesc.cuboid(Math.max(0.0005, b.width / 2), h / 2, Math.max(0.0005, b.depth / 2))
        .setTranslation(b.x, y, b.z)
        .setFriction(friction)
        .setRestitution(0.17),
    )
    staticBoxes.push(shape)
    return shape
  }
  function tracked(b: Bounds, y: number, h: number) {
    const c = box(b, y, h)
    let x = NaN,
      z = NaN,
      w = NaN,
      d = NaN
    movingBoxes.push(() => {
      if (x === b.x && z === b.z && w === b.width && d === b.depth) return
      x = b.x
      z = b.z
      w = b.width
      d = b.depth
      c.setEnabled(w > 0 && d > 0)
      c.setTranslation({ x, y, z })
      c.setHalfExtents({ x: Math.max(w, 0.001) * 0.5, y: h * 0.5, z: Math.max(d, 0.001) * 0.5 })
    })
  }
  const { plan } = state
  for (const r of plan.rooms) {
    const b = { x: r.at[0] + r.size[0] / 2, z: r.at[1] + r.size[1] / 2, width: r.size[0], depth: r.size[1] }
    box(b, -0.08, 0.16, r.floorType === 'tile' ? 0.32 : 0.68)
    box(b, plan.height + 0.08, 0.16)
  }
  const rotation = (yaw: number) => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
  for (const wall of state.walls) {
    const body = box(wall, (wall.bottom + plan.height) * 0.5, plan.height - wall.bottom)
    if (wall.angle) body.setRotation(rotation(wall.angle))
  }
  for (const q of state.structure.pieces) {
    const h = q.top - q.base,
      y = q.base + h / 2
    if (q.kind === 'column') {
      const body = simulation.createCollider(
        R.ColliderDesc.cylinder(h / 2, q.width / 2).setTranslation(q.x, y, q.z),
      )
      staticBoxes.push(body)
      continue
    }
    const body = box(q, y, h)
    if (q.yaw) body.setRotation(rotation(q.yaw))
    if (q.kind === 'lift') movingBoxes.push(() => body.setTranslation({ x: q.x, y: q.base + h / 2, z: q.z }))
  }
  for (const o of plan.objects) {
    const [w, h, d] = o.size
    const first = staticBoxes.length
    const [baseX, baseZ] = o.at
    if (o.type === 'stairs') {
      for (let i = 0; i < steps(o); i++) {
        const height = (h * (i + 1)) / steps(o),
          at = offset(o, d * (0.5 - (i + 0.5) / steps(o)))
        box(footprint({ ...o, at, size: [w, height, d / steps(o)] }), height * 0.5, height)
      }
    } else if (o.type === 'table') {
      const thick = Math.min(h * 0.12, 0.06)
      box(footprint(o), h - thick / 2, thick)
      for (const side of [-1, 1])
        for (const end of [-1, 1]) {
          const [x, z] = offset(o, d * 0.4 * side, w * 0.43 * end)
          box({ x, z, width: 0.064, depth: 0.064 }, (h - thick) / 2, h - thick)
        }
    } else if (o.type === 'sofa') {
      box(footprint(o), h * 0.255, h * 0.51, 1.04)
      box(footprint({ ...o, at: offset(o, -d * 0.385), size: [w, h, d * 0.23] }), h * 0.7, h * 0.6)
    } else box(footprint(o), h * 0.5, h)
    // Keep compound supports in sync with edits made after WASM startup.
    const parts = staticBoxes.slice(first).map((c) => {
      const local = c.translation()
      if (o.base) {
        local.y += o.base
        c.setTranslation(local)
      }
      return { c, local }
    })
    let lastX = baseX,
      lastZ = baseZ
    movingBoxes.push(() => {
      if (lastX === o.at[0] && lastZ === o.at[1]) return
      lastX = o.at[0]
      lastZ = o.at[1]
      for (const { c, local } of parts)
        c.setTranslation({ x: local.x + lastX - baseX, y: local.y, z: local.z + lastZ - baseZ })
    })
  }
  for (const d of state.doors) tracked(d.bounds, d.height / 2, d.height)
  for (const s of state.devices.stations.values())
    if (s.kind === 'fridge') tracked(s.bounds, (s.o.base ?? 0) + s.o.size[1] * 0.5, s.o.size[1])
  for (const d of state.drawers) tracked(d.bounds, (d.o.base ?? 0) + d.o.size[1] * 0.75, d.o.size[1] * 0.36)
  const entries = new Map<Loose, { body: R.RigidBody; quiet: number }>()
  function add(p: Loose) {
    const [w, h, d] = p.size,
      [x, y, z, a] = p.rotation
    const body = simulation.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation({ x, y, z, w: a })
        .setCcdEnabled(true)
        .setAngularDamping(0.86)
        .setLinearDamping(0.12),
    )
    function part(shape: R.ColliderDesc, j = 0, k = 0, l = 0) {
      simulation.createCollider(
        shape
          .setTranslation(j, k, l)
          .setFriction(p.friction ?? 0.64)
          .setRestitution(p.bounce ?? 0.26),
        body,
      )
    }
    if (p.kind === 'bottle') {
      part(R.ColliderDesc.cylinder(h * 0.337, w * 0.497), 0, -h * 0.163)
      part(R.ColliderDesc.cylinder(h * 0.163, w * 0.21), 0, h * 0.337)
    } else if (p.kind === 'mug') {
      part(R.ColliderDesc.cylinder(h * 0.5, d * 0.5), -w * 0.14)
      part(R.ColliderDesc.cuboid(w * 0.14, h * 0.27, d * 0.08), w * 0.36)
    } else if (p.kind === 'camera') {
      part(R.ColliderDesc.cuboid(w / 2, h * 0.45, d * 0.25), 0, -h * 0.04, d * 0.25)
      part(
        R.ColliderDesc.cylinder(d * 0.25, h * 0.408).setRotation({
          x: Math.SQRT1_2,
          y: 0,
          z: 0,
          w: Math.SQRT1_2,
        }),
        0,
        -h * 0.03,
        -d * 0.25,
      )
    } else part(R.ColliderDesc.cuboid(w / 2, h / 2, d / 2))
    const density = p.mass / Math.max(1e-8, body.mass())
    for (let i = 0; i < body.numColliders(); i++) body.collider(i).setDensity(density)
    body.recomputeMassPropertiesFromColliders()
    body.sleep()
    entries.set(p, { body, quiet: 0 })
    return body
  }
  let active = false,
    disposed = false,
    lag = 0
  function launch(origin: Vector, direction: Vector, strength: number) {
    const p = state.player.held
    if (
      !p ||
      disposed ||
      ![origin.x, origin.y, origin.z, direction.x, direction.y, direction.z, strength].every(Number.isFinite)
    )
      return false
    for (const fn of movingBoxes) fn()
    for (const [q, r] of entries)
      if (q === p || !q.moving) {
        simulation.removeRigidBody(r.body)
        entries.delete(q)
      }
    for (const q of state.props) if (!q.broken && q !== p && !entries.has(q)) add(q)
    const start = state.position
    // On the shared threshold both rectangles contain the player. Follow the
    // release point through an open doorway, never through an adjacent wall.
    const startRoom = plan.rooms.find((r) => inside([start.x, start.z], r)) ?? plan.rooms[0]
    const endRoom = plan.rooms.find((r) => inside([origin.x, origin.z], r))
    let room = startRoom
    if (endRoom && startRoom !== endRoom) {
      for (const door of state.doors) {
        if (
          door.progress < 0.999 ||
          !door.between.includes(startRoom.id) ||
          !door.between.includes(endRoom.id)
        )
          continue
        const cross = door.alongX ? 1 : 0
        const from = [start.x, start.z],
          end = [origin.x, origin.z]
        const span = end[cross] - from[cross]
        if (Math.abs(span) < 1e-8) continue
        const t = (door.at[cross] - from[cross]) / span
        const along = 1 - cross
        const side = from[along] + t * (end[along] - from[along])
        if (
          t >= -1e-6 &&
          t <= 1 &&
          Math.abs(door.at[along] - side) + p.size[along * 2] / 2 <= door.width / 2 &&
          origin.y + p.size[1] / 2 < door.height
        ) {
          room = endRoom
          break
        }
      }
    }
    const [w, h, d] = p.size
    const clamp = (n: number, u: number, v: number) => Math.max(u, Math.min(v, n))
    p.x = clamp(origin.x, room.at[0] + w * 0.5 + 0.045, room.at[0] + room.size[0] - w * 0.5 - 0.045)
    p.z = clamp(origin.z, room.at[1] + d * 0.5 + 0.045, room.at[1] + room.size[1] - d * 0.5 - 0.045)
    p.y = clamp(origin.y, h * 0.5 + 0.002, plan.height - h * 0.5 - 0.002)
    p.rotation = [0, 0, 0, 1]
    const b = add(p)
    // Resolve initial overlap against room geometry before enabling CCD.
    simulation.propagateModifiedBodyPositionsToColliders()
    for (let pass = 0; pass < 6; pass++) {
      let depth = 0.0005,
        normal: Vector | null = null
      for (let i = 0; i < b.numColliders(); i++)
        for (const other of staticBoxes) {
          if (!other.isEnabled()) continue
          const hit = b.collider(i).contactCollider(other, 0)
          if (hit && -hit.distance > depth) {
            depth = -hit.distance
            normal = hit.normal2
          }
        }
      if (!normal) break
      const t = b.translation()
      b.setTranslation(
        {
          x: t.x + (depth + 0.001) * normal.x,
          y: t.y + (depth + 0.001) * normal.y,
          z: t.z + (depth + 0.001) * normal.z,
        },
        false,
      )
      simulation.propagateModifiedBodyPositionsToColliders()
    }
    const power = clamp(strength, 0, 1)
    const speed =
      (power * Math.min(9, 6 / Math.sqrt(p.mass + 0.48))) /
      Math.max(0.001, Math.hypot(direction.x, direction.y, direction.z))
    b.setLinvel(
      { x: direction.x * speed, y: direction.y * speed + power * 0.65, z: direction.z * speed },
      true,
    )
    b.setAngvel({ x: power * -4, y: power * 2, z: 0.3 + power * 1.1 }, true)
    state.player.held = null
    active = p.moving = true
    return true
  }
  function step(seconds: number) {
    if (disposed || !active || !Number.isFinite(seconds) || seconds <= 0) return
    for (const fn of movingBoxes) fn()
    for (const [p, r] of entries)
      if (state.player.held === p) {
        simulation.removeRigidBody(r.body)
        entries.delete(p)
      }
    lag += Math.min(0.1, seconds)
    // Sample the change in velocity across each fixed solver substep. This catches
    // wall impacts, including contacts between two display frames at 20 fps.
    const fragile = [...entries].filter(([p]) => Number.isFinite(state.devices.things.get(p.id)?.breakSpeed))
    while (lag >= dt) {
      const prior = fragile.map(([p, r]) => (!p.broken && !r.body.isSleeping() ? r.body.linvel() : null))
      simulation.step()
      for (let i = 0; i < fragile.length; i++) {
        const a = prior[i]
        if (!a) continue
        const [p, r] = fragile[i],
          v = r.body.linvel(),
          thing = state.devices.things.get(p.id)!
        if (Math.hypot(a.x - v.x, a.y - v.y, a.z - v.z) < thing.breakSpeed) continue
        const point = r.body.translation()
        p.x = point.x
        p.y = point.y
        p.z = point.z
        p.rotation = [0, 0, 0, 1]
        p.broken = thing.broken = true
        thing.lit = thing.powered = p.moving = false
        simulation.removeRigidBody(r.body)
        entries.delete(p)
        state.dirty()
      }
      lag -= dt
    }
    active = false
    for (const [p, r] of entries) {
      const b = r.body
      if (b.isSleeping() && !p.moving) continue
      const t = b.translation(),
        q = b.rotation(),
        v = b.linvel(),
        spin = b.angvel()
      p.x = t.x
      p.y = t.y
      p.z = t.z
      p.rotation = [q.x, q.y, q.z, q.w]
      let ground = false
      for (let i = 0; i < b.numColliders(); i++)
        simulation.contactPairsWith(b.collider(i), () => {
          ground = true
        })
      const still =
        ground &&
        v.x * v.x + v.z * v.z + v.y * v.y < 0.0017 &&
        spin.x * spin.x + spin.y * spin.y + spin.z * spin.z < 1.6
      r.quiet = still ? r.quiet + seconds : 0
      if (r.quiet > 0.28 || b.isSleeping()) {
        b.sleep()
        p.moving = false
        state.dirty()
      } else active = p.moving = true
    }
  }
  return {
    step,
    launch,
    dispose() {
      if (!disposed) simulation.free()
      disposed = true
    },
  }
}
