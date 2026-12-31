import { blocked, doorBounds, footprint, opening, radius, wallsFor } from './layout.js'
import type { Bounds } from './layout.js'
import type { Plan, Target } from './types.js'
import { validate } from './validate.js'

/** Geometry in this world is the source for both render and walk collision shapes. */
export function compile(data: unknown) {
  const issues = validate(data)
  if (issues.length) throw new Error(issues.map((i) => i.path + ': ' + i.message).join('\n'))
  const plan = structuredClone(data) as Plan
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]))
  const doors = plan.doors.map((d) => {
    const [a, b] = d.between
    const cut = opening(d, rooms.get(a)!, rooms.get(b)!, plan.height)!
    return {
      ...cut,
      open: Boolean(d.open),
      progress: d.open ? 1 : 0,
      bounds: doorBounds(cut),
      closed: doorBounds(cut),
    }
  })
  const walls = wallsFor(plan, doors)
  const furniture = plan.objects.map(footprint)
  const colliders: Bounds[] = [...walls.filter((w) => !w.bottom), ...furniture, ...doors.map((d) => d.bounds)]
  const position = { x: plan.spawn.at[0], z: plan.spawn.at[1] }
  const lamps = new Map(plan.objects.filter((o) => o.type === 'lamp').map((o) => [o.id, Boolean(o.on)]))
  const doorIds = new Map(doors.map((d) => [d.id, d]))
  function target(id: string): Target | null {
    const d = doorIds.get(id)
    if (d && d.open && blocked(position.x, position.z, d.closed)) return null
    if (d) return { id, action: d.open ? 'close' : 'open' }
    return lamps.has(id) ? { id, action: lamps.get(id) ? 'off' : 'on' } : null
  }
  function toggle(id: string) {
    const d = doorIds.get(id)
    if (d) {
      // Never shut the leaf on an occupant of the doorway.
      if (d.open && blocked(position.x, position.z, d.closed)) return false
      d.open = !d.open
      return true
    }
    if (!lamps.has(id)) return false
    lamps.set(id, !lamps.get(id))
    return true
  }
  // The door slides into the wall. Only the exposed width can block a walker.
  function update(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return
    for (const d of doors) {
      if (!d.open && d.progress && blocked(position.x, position.z, d.closed)) d.open = true
      const next = Math.min(1, Math.max(0, d.progress + (d.open ? 1 : -1) * seconds * 2))
      if (next === d.progress && seconds > 0) continue
      d.progress = next
      const t = next * next * (3 - 2 * next)
      const width = d.width * (1 - t)
      Object.assign(d.bounds, doorBounds(d, width, -d.width * t * 0.5))
    }
  }
  update(0)

  function clear(x: number, z: number) {
    for (const box of colliders) if (box.width > 0 && box.depth > 0 && blocked(x, z, box)) return false
    return true
  }
  // Split long displacements before resolving per axis. This preserves wall
  // sliding without tunnelling through a thin wall after dropped frames.
  function move(dx: number, dz: number) {
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / (radius * 0.4))
    if (!Number.isFinite(steps) || steps < 1 || steps > 10000) return
    for (let i = 0; i < steps; i++) {
      const x = position.x + dx / steps,
        z = position.z + dz / steps
      if (clear(x, position.z)) position.x = x
      if (clear(position.x, z)) position.z = z
    }
  }
  return { plan, walls, colliders, doors, lamps, position, move, toggle, target, update }
}
export type World = ReturnType<typeof compile>
