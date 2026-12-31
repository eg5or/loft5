import { snapshotDevices, restoreDevices, stationBounds } from './devicesState.js'
import type { World } from './world.js'
import { inside, blocked, footprint, overlap, type Bounds } from './layout.js'
import { propBox, drawersAt, tread, type Loose } from './furniture.js'
import type { XZ } from './types.js'

const record = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o)
const valid = (o: unknown, n: number): o is number[] =>
  Array.isArray(o) && o.length === n && o.every(Number.isFinite)
const own = (o: unknown, key: string) => (record(o) && Object.hasOwn(o, key) ? o[key] : undefined)
const layoutCache = new WeakMap<World, ReturnType<typeof layout>>()

// The identity of a piece is structural. Changing finishes or the order of
// the plan must not erase a user's arrangement. A replaced or resized piece
// must not inherit the state of a different object with its old id.
function layout(w: World, rememberOrigin: boolean) {
  const shapes: Record<string, string> = Object.create(null)
  const origins: Record<string, number[]> = Object.create(null)
  for (const o of w.plan.objects) {
    shapes[o.id] = JSON.stringify([
      o.type,
      o.asset,
      o.size,
      o.yaw ?? 0,
      !!o.climbable,
      !!o.on,
      ...(o.base ? [o.base] : []),
    ])
    if (rememberOrigin) origins[o.id] = o.at.slice()
  }
  for (const [index, p] of (w.plan.props ?? []).entries()) {
    const state = w.devices.things.get(p.id)
    const components = w.props[index]?.components
    const vessel = components?.LiquidContainer
    shapes[p.id] = JSON.stringify([
      p.kind,
      p.size,
      p.at,
      p.y ?? 0,
      state?.capacity,
      state?.breakSpeed,
      Object.keys(components ?? {})
        .filter((key) => components?.[key])
        .sort(),
      own(vessel, 'liquid'),
      own(vessel, 'volumeML'),
      own(vessel, 'sealed'),
    ])
  }
  for (const d of w.plan.doors)
    shapes[d.id] = JSON.stringify([d.at, d.width, !!d.open, ...[...d.between].sort()])
  return { version: 1, id: w.plan.id ?? '', shapes, origins }
}

export function snapshot(w: World) {
  return {
    version: 2,
    layout: layoutCache.get(w) ?? layout(w, false),
    devices: snapshotDevices(w),
    doors: Object.fromEntries(w.doors.map((d) => [d.id, d.open])),
    lamps: Object.fromEntries(w.lamps),
    drawers: Object.fromEntries(w.drawers.map((d) => [d.id, d.open])),
    furniture: w.plan.objects.map((o) => ({ id: o.id, at: o.at.slice() })),
    props: w.props.map((p) => ({ id: p.id, position: [p.x, p.y, p.z], rotation: p.rotation.slice() })),
  }
}

function occupied(w: World, b: Bounds) {
  return blocked(w.position.x, w.position.z, b) || blocked(w.plan.spawn.at[0], w.plan.spawn.at[1], b)
}
function obstructsDoor(w: World, b: Bounds) {
  return w.doors.some((d) => overlap(d.closed, b) || blocked(d.at[0], d.at[1], b))
}
function savedRows(raw: unknown, compatible: (id: string) => boolean, limit: number) {
  const result = new Map<string, Record<string, unknown>>()
  if (Array.isArray(raw))
    for (const row of raw.slice(0, limit)) {
      if (!record(row) || typeof row.id !== 'string' || !compatible(row.id) || result.has(row.id)) continue
      result.set(row.id, row)
    }
  return result
}

// Resolve final poses in a separate set before committing. Sequential relocate()
// loses cycles such as two identical chairs swapped via a third free spot.
// When a rejected proposal returns to its home, recheck only its neighbours.
function settle<U>(home: U[], proposed: U[], clash: (a: U, b: U) => boolean) {
  if (!proposed.some((q, i) => q !== home[i])) return
  const check: number[] = []
  function fallback(i: number) {
    if (proposed[i] !== home[i]) {
      proposed[i] = home[i]
      check.push(i)
    }
  }
  for (let i = 0; i < proposed.length; i++) {
    for (let j = 0; j < i; j++) {
      if (proposed[i] === home[i] && proposed[j] === home[j]) continue
      if (clash(proposed[i], proposed[j])) {
        fallback(i)
        fallback(j)
      }
    }
  }
  while (check.length) {
    const i = check.pop()!
    for (let j = 0; j < proposed.length; j++)
      if (proposed[j] !== home[j] && clash(proposed[i], proposed[j])) fallback(j)
  }
}

function relocateAll(w: World, input: Record<string, unknown>, compatible: (id: string) => boolean) {
  const units = w.plan.objects
  const old = w.furniture
  const furnitureRows = savedRows(input.furniture, compatible, 2048)
  const propRows = savedRows(input.props, compatible, 512)
  const target = units.map((o, i) => {
    const at = furnitureRows.get(o.id)?.at
    if (o.railings || !valid(at, 2) || (o.at[0] === at[0] && o.at[1] === at[1])) return old[i]
    const b = footprint({ ...o, at: at as XZ })
    if (
      occupied(w, b) ||
      w.occupiedByStructure(b, o.base ?? 0, (o.base ?? 0) + o.size[1]) ||
      (o.base &&
        !w.structure.pieces.some(
          (q) =>
            q.kind === 'deck' &&
            q.top === o.base &&
            Math.abs(b.x - q.x) + b.width / 2 <= q.width / 2 + 1e-6 &&
            Math.abs(b.z - q.z) + b.depth / 2 <= q.depth / 2 + 1e-6,
        )) ||
      obstructsDoor(w, b) ||
      !w.plan.rooms.some((r) => inside([b.x, b.z], r, b.width / 2 + 0.04, b.depth / 2 + 0.04))
    )
      return old[i]
    return b
  })
  const defaults = w.props.map((p) => {
    const shape = propBox(p)
    const base = old.findIndex(
      (b, i) =>
        Math.abs(p.y - shape.height / 2 - (units[i].base ?? 0) - units[i].size[1]) < 0.002 &&
        overlap(b, shape),
    )
    return { p, base }
  })

  type Pose = { p: Loose; box: ReturnType<typeof propBox>; bottom: number; top: number }
  function pose(p: Loose): Pose {
    const box = propBox(p)
    return { p, box, bottom: p.y - box.height * 0.5, top: p.y + box.height * 0.5 }
  }
  function proposed(home: Pose) {
    const p = home.p,
      row = propRows.get(p.id)
    if (!row) return home
    const at =
      input.version === 1 && valid(row.at, 2)
        ? [row.at[0], (typeof row.y === 'number' ? row.y : 0) + p.size[1] / 2, row.at[1]]
        : row.position
    if (!valid(at, 3)) return home
    const [x, y, z] = at
    if (y < 0 || y > w.plan.height) return home
    let rotation = p.rotation
    if (row.rotation !== undefined) {
      if (!valid(row.rotation, 4)) return home
      const norm = Math.hypot(...row.rotation)
      if (Math.abs(norm - 1) > 0.01) return home
      rotation = (
        Math.abs(norm - 1) < 1e-9 ? [...row.rotation] : row.rotation.map((a) => a / norm)
      ) as Loose['rotation']
    }
    if (p.x === x && p.y === y && p.z === z && rotation.every((value, i) => value === p.rotation[i]))
      return home
    const next = pose({ ...p, x, y, z, rotation, moving: false })
    const b = next.box
    if (
      occupied(w, b) ||
      obstructsDoor(w, b) ||
      !w.plan.rooms.some((r) => inside([x, z], r, b.width / 2 + 0.04, b.depth / 2 + 0.04))
    )
      return home
    // Resting curved bodies can settle a few millimetres below their
    // conservative box. Correct this residual, never restore free flight.
    let floor = 0,
      supported = true
    for (const q of w.structure.pieces)
      if (
        q.kind === 'deck' &&
        q.top <= next.bottom + 0.025 &&
        Math.abs(q.x - x) < q.width / 2 &&
        Math.abs(q.z - z) < q.depth / 2
      )
        floor = Math.max(floor, q.top)
    if (w.occupiedByStructure(b, Math.max(floor, next.bottom), next.top)) return home
    for (let i = 0; i < target.length; i++) {
      if (!overlap(b, target[i])) continue
      const o = units[i]
      if ((o.base ?? 0) >= next.top) continue
      const h =
        o.type === 'stairs'
          ? tread({ ...o, at: [target[i].x, target[i].z] }, x, z)
          : o.type === 'sofa'
            ? (o.base ?? 0) + o.size[1] * 0.51
            : (o.base ?? 0) + o.size[1]
      if (h > floor) {
        floor = h
        supported =
          Math.abs(target[i].x - x) <= target[i].width / 2 && Math.abs(target[i].z - z) <= target[i].depth / 2
      }
    }
    if (!supported) return home
    if (p.broken) {
      next.p.y = floor
      return next
    }
    const slack = Math.min(0.025, b.height * 0.23)
    if (
      next.bottom < floor - slack ||
      next.bottom > floor + 0.008 ||
      floor + b.height > w.plan.height + 0.001
    )
      return home
    next.p.y = floor + b.height * 0.5
    next.bottom = floor
    next.top = floor + b.height
    return next
  }

  // A changed layout may have a new floor object under previously moved
  // furniture. Preserve the new object's home and roll back just the conflict.
  let placed: Pose[] = []
  for (let attempt = 0; attempt <= 2; attempt++) {
    if (attempt === 2) for (let i = 0; i < target.length; i++) target[i] = old[i]
    settle(old, target, overlap)
    const home = defaults.map(({ p, base }) => {
      const dx = base < 0 ? 0 : target[base].x - old[base].x
      const dz = base < 0 ? 0 : target[base].z - old[base].z
      return pose({ ...p, x: p.x + dx, z: p.z + dz })
    })
    placed = home.map(proposed)
    settle(
      home,
      placed,
      (a, b) =>
        !a.p.broken &&
        !b.p.broken &&
        a.bottom < b.top - 0.001 &&
        b.bottom < a.top - 0.001 &&
        overlap(a.box, b.box),
    )
    let blocked = false
    for (let i = 0; i < placed.length; i++) {
      if (placed[i] !== home[i] || placed[i].p.broken) continue
      for (let j = 0; j < target.length; j++) {
        if (target[j] === old[j] || defaults[i].base === j) continue
        if (placed[i].bottom < units[j].size[1] - 0.001 && overlap(placed[i].box, target[j])) {
          target[j] = old[j]
          blocked = true
        }
      }
    }
    if (!blocked) break
  }
  for (let i = 0; i < target.length; i++) {
    if (target[i] === old[i]) continue
    units[i].at = [target[i].x, target[i].z]
    Object.assign(old[i], target[i])
  }
  for (let i = 0; i < placed.length; i++) Object.assign(w.props[i], placed[i].p)
}

export function restore(w: World, input: unknown) {
  if (!record(input) || (input.version !== 1 && input.version !== 2)) return false
  if (w.player.held || w.player.seat || w.props.some((p) => p.moving)) return false
  const source = input.layout
  if (
    source !== undefined &&
    (!record(source) || source.version !== 1 || !record(source.shapes) || !record(source.origins))
  )
    return false
  const current = layoutCache.get(w) ?? layout(w, true)
  if (record(source) && source.id !== current.id) return false
  const compatible = (id: string) => {
    if (!record(source)) return true
    if (own(source.shapes, id) !== current.shapes[id]) return false
    const base = own(source.origins, id)
    return base === undefined || (valid(base, 2) && base.every((n, i) => n === current.origins[id]?.[i]))
  }
  const lights = input.version === 1 ? input.lights : input.lamps
  function flag(o: unknown, id: string, fallback: boolean) {
    const value = own(o, id)
    return compatible(id) && typeof value === 'boolean' ? value : fallback
  }
  if (input.devices !== undefined && (!record(input.devices) || input.devices.version !== 1)) return false
  const raw = record(input.devices) ? input.devices : undefined
  if (raw) {
    const things = Object.fromEntries(
      w.props.filter((p) => compatible(p.id)).map((p) => [p.id, own(raw.things, p.id)]),
    )
    restoreDevices(w, { version: 1, things })
  }
  relocateAll(w, input, compatible)
  for (const [id, value] of w.lamps) w.lamps.set(id, flag(lights, id, value))
  for (const d of w.doors) {
    d.open = flag(input.doors, d.id, d.open) || occupied(w, d.closed)
    d.progress = +d.open
  }
  for (const c of w.drawers) {
    c.open = false
    c.progress = 0
  }
  w.update(0)
  for (const c of w.drawers) {
    const b = drawersAt(c.o, 1)
    if (!flag(input.drawers, c.id, false) || occupied(w, b) || obstructsDoor(w, b)) continue
    if (
      w.props.some((p) => {
        if (p.broken) return false
        const a = propBox(p)
        return (
          overlap(a, b) &&
          p.y + a.height * 0.5 > c.o.size[1] * 0.56 &&
          p.y - a.height * 0.5 < c.o.size[1] * 0.93
        )
      })
    )
      continue
    if (w.toggle(c.id)) c.progress = 1
  }
  if (raw) {
    const stations = Object.fromEntries(
      [...w.devices.stations].map(([id, s]) => {
        let value = flag(raw.stations, id, s.active)
        if (s.kind === 'fridge') {
          const b = stationBounds(s.o, 1)
          if (occupied(w, b) || obstructsDoor(w, b)) value = false
        }
        return [id, value]
      }),
    )
    restoreDevices(w, { version: 1, stations, patches: raw.patches })
  }
  w.update(0)
  w.dirty()
  return true
}

export function persistence(world: World, key: string, storage: Storage, warning: () => void) {
  const prefix = 'loft5:' + encodeURIComponent(key) + ':v'
  const current = prefix + '2',
    legacy = prefix + '1'
  if (!layoutCache.has(world)) layoutCache.set(world, layout(world, true))
  let readOnly = false,
    seen = -1,
    resetPending = false
  let settled = snapshot(world).props
  function save(force = false) {
    if (resetPending || readOnly || (!force && seen === world.revision)) return
    try {
      const next = snapshot(world)
      // A flying object must not prevent unrelated commands from being
      // persisted on pagehide. Keep its last grounded pose until Rapier sleeps.
      for (let i = 0; i < world.props.length; i++) if (world.props[i].moving) next.props[i] = settled[i]
      storage.setItem(current, JSON.stringify(next))
      settled = next.props
      seen = world.revision
    } catch {
      readOnly = true
      warning()
    }
  }
  try {
    const raw = storage.getItem(current),
      prior = raw ?? storage.getItem(legacy)
    if (prior !== null) {
      if (!restore(world, JSON.parse(prior))) throw Error('Unsupported save')
      settled = snapshot(world).props
      if (raw === null) save(true)
    }
    seen = world.revision
  } catch {
    readOnly = true
    warning()
  }
  return {
    save,
    reset() {
      try {
        // Keep the tombstone even if a pending frame or pagehide tries saving.
        storage.setItem(current, '{"version":2}')
        resetPending = true
        return true
      } catch {
        warning()
        return false
      }
    },
  }
}
