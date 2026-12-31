import { sections, clashes, onSlab, stairGuards } from './architecture.js'
import { createDevicesState, stationBounds } from './devicesState.js'
import { blocked, doorBounds, footprint, opening, radius, wallsFor, inside, overlap } from './layout.js'
import type { Bounds } from './layout.js'
import type { Plan, Target } from './types.js'
import { loose, offset, tread, onTop, drawersAt, placement, propBox, type Loose } from './furniture.js'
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
  const structure = sections(plan.architecture, plan.height)
  const { pieces, lifts } = structure
  pieces.push(...stairGuards(plan))
  const slabs = pieces.filter((p) => p.kind === 'deck' || p.kind === 'lift')
  const furniture = plan.objects.map(footprint)
  const props = (plan.props ?? []).map(loose)
  const devices = createDevicesState(plan, props)
  const fridges = [...devices.stations.values()].filter((s) => s.kind === 'fridge')
  const stairs = plan.objects.filter((o) => o.type === 'stairs' || o.climbable)
  const fixed = walls.filter((w) => !w.bottom)
  const drawers = plan.objects
    .filter((o) => o.type === 'cabinet')
    .map((o) => ({ o, id: o.id, progress: 0, open: false, bounds: drawersAt(o, 0) }))
  const solid = furniture.filter((_, i) => !stairs.includes(plan.objects[i]))
  const colliders: Bounds[] = [
    ...fixed,
    ...fridges.map((s) => s.bounds),
    ...solid,
    ...doors.map((d) => d.bounds),
    ...drawers.map((c) => c.bounds),
  ]
  // Only structures with elevated furnishings need vertical filtering of
  // legacy furniture footprints. Avoid any new hot-path cost in old scenes.
  const levels = slabs.length ? new Map<Bounds, [number, number]>() : undefined
  if (levels) {
    plan.objects.forEach((o, i) => levels.set(furniture[i], [o.base ?? 0, (o.base ?? 0) + o.size[1]]))
    for (const d of doors) levels.set(d.bounds, [0, d.height])
    for (const d of drawers) levels.set(d.bounds, [d.o.base ?? 0, (d.o.base ?? 0) + d.o.size[1]])
    for (const s of fridges) levels.set(s.bounds, [s.o.base ?? 0, (s.o.base ?? 0) + s.o.size[1]])
  }
  const player = {
    seat: null as string | null,
    exit: [0, 0] as [number, number],
    held: null as Loose | null,
    y: 0,
    vy: 0,
    grounded: true,
    squeeze: 0,
    crouch: 0,
  }
  let revision = 0
  function dirty() {
    revision++
  }
  function floorAt(x: number, z: number, from = player.y) {
    let h = 0
    for (const o of stairs) if ((o.base ?? 0) <= from + 0.205) h = Math.max(h, tread(o, x, z))
    for (const q of slabs) if (q.top <= from + 0.205 && q.top > h && onSlab(q, x, z)) h = q.top
    return h
  }
  const nearby = (q: Bounds) => blocked(position.x, position.z, q, 1.35)
  const inMotion = () => lifts.some((l) => l.duration > 0 && onSlab(l.platform, position.x, position.z))
  function ride(id: string) {
    const l = lifts.find((l) => l.id === id)
    if (!l || l.duration || player.seat || !player.grounded || !nearby(l.platform)) return false
    const q = l.platform,
      { x, z } = position
    const inside = onSlab(q, x, z, radius)
    if (!inside && blocked(x, z, q, radius - 0.001)) return false
    // From outside, request an empty platform at the current landing.
    const dest = inside ? (q.top === 0 ? l.max : 0) : player.y
    if (dest === q.top || (dest !== 0 && dest !== l.max)) return false
    l.from = q.top
    l.target = dest
    l.time = 0
    l.duration = Math.max(1, l.max / 1.1)
    return true
  }
  function occupiedByStructure(b: Bounds, base: number, top: number) {
    return (
      pieces.some((q) => clashes(q, b, base, top)) ||
      lifts.some((l) => overlap(l.platform, b) && base < l.max + 1.78)
    )
  }
  function sit(id: string) {
    const o = plan.objects.find((o) => o.id === id && o.type === 'sofa')
    if (
      !o ||
      player.seat ||
      !player.grounded ||
      player.held ||
      inMotion() ||
      Math.abs((o.base ?? 0) - player.y) > 0.42
    )
      return false
    const [x, z] = offset(o, o.size[2] * 0.16)
    if (Math.hypot(position.x - x, position.z - z) > 2.7) return false
    player.exit = [position.x, position.z]
    player.seat = id
    position.x = x
    position.z = z
    player.y = o.base ?? 0
    return true
  }
  function stand() {
    const o = plan.objects.find((o) => o.id === player.seat)
    if (!o) return false
    const [x, z] =
      [
        offset(o, o.size[2] / 2 + 0.26),
        player.exit,
        offset(o, 0, o.size[0] / 2 + 0.26),
        offset(o, 0, -o.size[0] / 2 - 0.26),
      ].find(([u, v]) => clear(u, v)) ?? []
    if (x === undefined || z === undefined) return false
    player.seat = null
    position.x = x
    position.z = z
    player.y = floorAt(x, z)
    return true
  }
  function take(id: string) {
    const p = props.find((p) => p.id === id)
    if (
      !p ||
      player.held ||
      Math.hypot(p.x - position.x, p.z - position.z) > 1.65 ||
      p.y - player.y > 2.05 ||
      p.y < player.y - 0.48
    )
      return false
    const t = devices.things.get(id)
    if (t?.broken) {
      if (t.cleared) return false
      t.cleared = true
      dirty()
      return true
    }
    p.moving = false
    player.held = p
    return true
  }
  function place(x: number, z: number, support?: string) {
    const p = player.held
    if (!p || Math.hypot(x - position.x, z - position.z) > 1.85) return false
    const spot = placement(plan, props, p, x, z, support, player.y)
    if (!spot) return false
    const b = { x, z, width: p.size[0], depth: p.size[2] }
    if (
      occupiedByStructure(b, spot.y - p.size[1] / 2, spot.y + p.size[1] / 2) ||
      doors.some((d) => overlap(b, d.closed)) ||
      fridges.some((s) => s.progress > 0 && overlap(b, s.bounds)) ||
      drawers.some((d) => d.progress > 0 && overlap(b, d.bounds))
    )
      return false
    Object.assign(p, spot)
    p.rotation = [0, 0, 0, 1]
    player.held = null
    dirty()
    return true
  }
  function relocate(id: string, x: number, z: number) {
    const i = plan.objects.findIndex((o) => o.id === id)
    if (
      i < 0 ||
      plan.objects[i].railings ||
      !Number.isFinite(x + z) ||
      player.seat === id ||
      fridges.some((s) => s.o.id === id && (s.active || s.progress > 0)) ||
      drawers.some((d) => d.id === id && d.progress > 0)
    )
      return false
    const obj = plan.objects[i]
    const b = footprint({ ...obj, at: [x, z] })
    if (
      occupiedByStructure(b, obj.base ?? 0, (obj.base ?? 0) + obj.size[1]) ||
      (obj.base &&
        !slabs.some(
          (q) =>
            q.kind === 'deck' &&
            Math.abs(q.top - obj.base!) < 1e-6 &&
            Math.abs(x - q.x) + b.width / 2 <= q.width / 2 + 1e-6 &&
            Math.abs(z - q.z) + b.depth / 2 <= q.depth / 2 + 1e-6,
        )) ||
      !plan.rooms.some((r) => inside([x, z], r, b.width / 2 + 0.04, b.depth / 2 + 0.04)) ||
      blocked(position.x, position.z, b) ||
      furniture.some((f, k) => k !== i && overlap(b, f)) ||
      fridges.some((s) => s.progress && overlap(s.bounds, b)) ||
      drawers.some((d) => d.progress && overlap(d.bounds, b))
    )
      return false
    const cargo = props.filter(
      (p) =>
        !p.broken &&
        p !== player.held &&
        onTop(obj, p.x, p.z) &&
        Math.abs(p.y - propBox(p).height / 2 - (obj.base ?? 0) - obj.size[1]) < 0.02,
    )
    if (props.some((p) => !p.broken && !cargo.includes(p) && p !== player.held && overlap(b, propBox(p))))
      return false
    for (const p of cargo) {
      p.x += x - obj.at[0]
      p.z += z - obj.at[1]
    }
    obj.at = [x, z]
    Object.assign(furniture[i], b)
    dirty()
    return true
  }
  const position = { x: plan.spawn.at[0], z: plan.spawn.at[1] }
  const lamps = new Map(plan.objects.filter((o) => o.type === 'lamp').map((o) => [o.id, Boolean(o.on)]))
  const doorIds = new Map(doors.map((d) => [d.id, d]))
  function target(id: string): Target | null {
    const lift = lifts.find((l) => l.id === id)
    if (lift)
      return !lift.duration && nearby(lift.platform) ? { id, action: lift.platform.top ? 'off' : 'on' } : null
    const d = doorIds.get(id)
    if (d && d.open && blocked(position.x, position.z, d.closed)) return null
    if (d) return { id, action: d.open ? 'close' : 'open' }
    const c = drawers.find((c) => c.id === id)
    if (c) return { id, action: c.open ? 'close' : 'open' }
    if (plan.objects.some((o) => o.type === 'sofa' && o.id === id))
      return { id, action: player.seat ? 'stand' : 'sit' }
    const station = devices.stations.get(id)
    if (station)
      return {
        id,
        action:
          station.kind === 'fridge' ? (station.active ? 'close' : 'open') : station.active ? 'off' : 'on',
      }
    if (devices.things.get(id)?.cleared) return null
    if (props.some((p) => p.id === id && p !== player.held)) return { id, action: 'take' }
    return lamps.has(id) ? { id, action: lamps.get(id) ? 'off' : 'on' } : null
  }
  function toggle(id: string) {
    if (lifts.some((l) => l.id === id)) return ride(id)
    const d = doorIds.get(id)
    if (d) {
      // Never shut the leaf on an occupant of the doorway.
      if (d.open && blocked(position.x, position.z, d.closed)) return false
      d.open = !d.open
      dirty()
      return true
    }
    const c = drawers.find((c) => c.id === id)
    if (c) {
      const ext = drawersAt(c.o, 1)
      if (
        !c.open &&
        (blocked(position.x, position.z, ext) ||
          !plan.rooms.some((r) => inside([ext.x, ext.z], r, ext.width / 2 + 0.04, ext.depth / 2 + 0.04)) ||
          occupiedByStructure(ext, c.o.base ?? 0, (c.o.base ?? 0) + c.o.size[1]) ||
          furniture.some((b, i) => plan.objects[i] !== c.o && overlap(b, ext)) ||
          fridges.some((s) => s.active && overlap(stationBounds(s.o, 1), ext)) ||
          drawers.some((other) => other !== c && other.open && overlap(ext, drawersAt(other.o, 1))))
      )
        return false
      c.open = !c.open
      dirty()
      return true
    }
    const station = devices.stations.get(id)
    if (station) {
      if (station.kind === 'fridge' && !station.active) {
        const b = stationBounds(station.o, 1)
        if (
          blocked(position.x, position.z, b) ||
          !plan.rooms.some((r) => inside([b.x, b.z], r, b.width / 2 + 0.04, b.depth / 2 + 0.04)) ||
          occupiedByStructure(b, station.o.base ?? 0, (station.o.base ?? 0) + station.o.size[1]) ||
          furniture.some((q, i) => plan.objects[i] !== station.o && overlap(q, b)) ||
          drawers.some((d) => d.open && overlap(drawersAt(d.o, 1), b)) ||
          fridges.some((s) => s !== station && s.active && overlap(stationBounds(s.o, 1), b)) ||
          props.some((p) => !p.broken && p !== player.held && overlap(propBox(p), b))
        )
          return false
      }
      station.active = !station.active
      dirty()
      return true
    }
    if (!lamps.has(id)) return player.seat === id ? stand() : sit(id)
    dirty()
    lamps.set(id, !lamps.get(id))
    return true
  }
  // The door slides into the wall. Only the exposed width can block a walker.
  function update(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0) return
    for (const l of lifts) {
      if (!l.duration) continue
      const q = l.platform
      l.time = Math.min(l.duration, l.time + seconds)
      const t = l.time / l.duration
      const rider = onSlab(q, position.x, position.z) && Math.abs(player.y - q.top) < 0.001
      q.top = l.from + (l.target - l.from) * t * t * (3 - 2 * t)
      q.base = q.top - 0.1
      if (t >= 1) l.duration = 0
      if (rider) {
        player.y = q.top
        player.vy = 0
        player.grounded = true
      }
    }
    for (const s of fridges) {
      if (s.active && s.progress < 1 && blocked(position.x, position.z, stationBounds(s.o, 1))) {
        s.active = false
        dirty()
      }
      const next = Math.max(0, Math.min(1, s.progress + seconds * (s.active ? 1.64 : -1.84)))
      if (next === s.progress && seconds !== 0) continue
      s.progress = next
      Object.assign(s.bounds, stationBounds(s.o, next * next * (3 - 2 * next)))
    }
    for (const c of drawers) {
      if (c.open && c.progress < 1 && blocked(position.x, position.z, drawersAt(c.o, 1))) {
        c.open = false
        dirty()
      }
      const next = Math.max(0, Math.min(1, c.progress + seconds * (c.open ? 2.45 : -2.45)))
      if (c.progress !== next || seconds === 0) {
        c.progress = next
        Object.assign(c.bounds, drawersAt(c.o, next * next * (3 - 2 * next)))
      }
    }
    for (const d of doors) {
      if (!d.open && d.progress && blocked(position.x, position.z, d.closed)) {
        d.open = true
        dirty()
      }
      const next = Math.min(1, Math.max(0, d.progress + (d.open ? 1 : -1) * seconds * 2))
      if (next === d.progress && seconds > 0) continue
      d.progress = next
      const t = next * next * (3 - 2 * next)
      const width = d.width * (1 - t)
      Object.assign(d.bounds, doorBounds(d, width, -d.width * t * 0.5))
    }
  }
  update(0)

  function clear(x: number, z: number, clearance = radius, feet = player.y) {
    if (!Number.isFinite(x + z) || !plan.rooms.some((r) => inside([x, z], r))) return false
    const head = feet + 1.78 - 0.48 * player.crouch
    for (const b of colliders) {
      if (!(b.width > 0 && b.depth > 0 && blocked(x, z, b, clearance))) continue
      const span = levels?.get(b)
      if (span && (span[0] >= head || span[1] <= feet - 0.01)) continue
      return false
    }
    for (const l of lifts)
      if ((l.duration || Math.abs(l.platform.top - feet) > 0.205) && onSlab(l.platform, x, z)) return false
    for (const q of pieces) {
      if (q.top <= feet + 1e-6 || q.base >= head) continue
      if ((q.kind === 'deck' || q.kind === 'lift') && q.top <= feet + 0.205) continue
      if (q.kind === 'column') {
        if (Math.hypot(x - q.x, z - q.z) < q.width / 2 + clearance) return false
      } else if (blocked(x, z, q, clearance)) return false
    }
    return true
  }
  function jump() {
    if (!player.grounded || player.seat || player.crouch > 0.1 || inMotion()) return false
    player.vy = 3.36
    player.grounded = false
    return true
  }
  function integrate(dt: number, crouch = false) {
    const floor = floorAt(position.x, position.z)
    player.crouch +=
      ((crouch && player.grounded && !player.seat ? 1 : 0) - player.crouch) * (1 - Math.exp(-dt * 12))
    player.vy -= 9.81 * dt
    player.y += player.vy * dt
    let roof = plan.height
    for (const q of pieces)
      if (q.base > Math.max(floor, player.y) + 0.205 && blocked(position.x, position.z, q))
        roof = Math.min(roof, q.base)
    player.crouch = Math.max(player.crouch, Math.min(1, (floor + 1.78 - roof) / 0.48))
    const ceiling = Math.max(floor, roof - 1.78 + player.crouch * 0.48)
    if (player.y > ceiling) {
      player.y = ceiling
      player.vy = Math.min(0, player.vy)
    }
    player.grounded = player.y <= floor + 0.0001 && player.vy <= 0
    if (player.grounded) {
      player.y = floor
      player.vy = 0
    }
    const tight = !player.seat && flanked(position.x, position.z)
    player.squeeze += ((tight ? 1 : 0) - player.squeeze) * (1 - Math.exp(-dt * 8))
  }
  // Opposing normals distinguish a passage from two coincident walls or a corner.
  function flanked(x: number, z: number) {
    let left = false,
      right = false,
      front = false,
      back = false
    for (const b of colliders) {
      if (!b.width || !b.depth || !blocked(x, z, b, 0.303)) continue
      const u = x - b.x,
        v = z - b.z
      if (Math.abs(v) <= b.depth / 2 + 0.215) {
        if (u < 0) left = true
        else right = true
      }
      if (Math.abs(u) <= b.width / 2 + 0.215) {
        if (v < 0) front = true
        else back = true
      }
    }
    return (left && right) || (front && back)
  }
  function canWalk(x: number, z: number, fromHeight = player.y) {
    const h = floorAt(x, z, fromHeight)
    if (h > fromHeight + 0.205) return false
    const feet = Math.max(h, fromHeight)
    if (clear(x, z, radius, feet)) return true
    // Relax only when flanked. A single obstacle retains the normal capsule clearance.
    if (!clear(x, z, 0.148, feet)) return false
    return flanked(x, z)
  }
  // Split long displacements before resolving per axis. This preserves wall
  // sliding without tunnelling through a thin wall after dropped frames.
  function move(dx: number, dz: number) {
    if (player.seat || inMotion()) return
    const steps = Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / (radius * 0.4))
    if (!Number.isFinite(steps) || steps < 1 || steps > 10000) return
    for (let i = 0; i < steps; i++) {
      const x = position.x + dx / steps,
        z = position.z + dz / steps
      if (canWalk(x, position.z)) position.x = x
      if (canWalk(position.x, z)) position.z = z
      const ground = floorAt(position.x, position.z)
      if (player.grounded && Math.abs(ground - player.y) < 0.206) player.y = ground
    }
  }
  return {
    plan,
    structure,
    ride,
    occupiedByStructure,
    walls,
    colliders,
    furniture,
    props,
    devices,
    player,
    drawers,
    clear,
    canWalk,
    stand,
    sit,
    integrate,
    jump,
    floorAt,
    take,
    place,
    relocate,
    dirty,
    get seat() {
      return player.seat
    },
    get revision() {
      return revision
    },
    doors,
    lamps,
    position,
    move,
    toggle,
    target,
    update,
  }
}
export type World = ReturnType<typeof compile>
