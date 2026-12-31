import { snapshotDevices, restoreDevices } from './devicesState.js'
import type { World } from './world.js'
import { inside } from './layout.js'
const record = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o)
const valid = (o: unknown, n: number): o is number[] =>
  Array.isArray(o) && o.length === n && o.every(Number.isFinite)
export function snapshot(w: World) {
  return {
    version: 2,
    devices: snapshotDevices(w),
    doors: Object.fromEntries(w.doors.map((d) => [d.id, d.open])),
    lamps: Object.fromEntries(w.lamps),
    drawers: Object.fromEntries(w.drawers.map((d) => [d.id, d.open])),
    furniture: w.plan.objects.map((o) => ({ id: o.id, at: o.at.slice() })),
    props: w.props.map((p) => ({ id: p.id, position: [p.x, p.y, p.z], rotation: p.rotation.slice() })),
  }
}
export function restore(w: World, input: unknown) {
  if (!record(input) || (input.version !== 1 && input.version !== 2)) return false
  const lamps = input.version === 1 ? input.lights : input.lamps
  function flag(o: unknown, id: string, fallback: boolean) {
    return record(o) && typeof o[id] === 'boolean' ? o[id] : fallback
  }
  if (Array.isArray(input.furniture))
    for (const row of input.furniture) {
      if (!record(row) || typeof row.id !== 'string' || !valid(row.at, 2)) continue
      const o = w.plan.objects.find((o) => o.id === row.id)
      if (o && (o.at[0] !== row.at[0] || o.at[1] !== row.at[1])) w.relocate(row.id, row.at[0], row.at[1])
    }
  for (const [id, value] of w.lamps) w.lamps.set(id, flag(lamps, id, value))
  for (const d of w.doors) {
    d.open = flag(input.doors, d.id, d.open)
    d.progress = +d.open
  }
  for (const c of w.drawers) {
    const wanted = flag(input.drawers, c.id, c.open)
    if (wanted !== c.open) w.toggle(c.id)
    c.progress = +c.open
  }
  if (Array.isArray(input.props))
    for (const row of input.props) {
      if (!record(row)) continue
      const p = w.props.find((p) => p.id === row.id)
      if (!p) continue
      const at =
        input.version === 1 && valid(row.at, 2)
          ? [row.at[0], Number(row.y ?? 0) + p.size[1] / 2, row.at[1]]
          : row.position
      if (!valid(at, 3)) continue
      const [x, y, z] = at
      if (!w.plan.rooms.some((r) => inside([x, z], r, 0.04, 0.04)) || y < 0 || y > w.plan.height) continue
      Object.assign(p, { x, y, z, moving: false })
      if (valid(row.rotation, 4) && Math.abs(Math.hypot(...row.rotation) - 1) < 0.01)
        p.rotation = [...row.rotation] as typeof p.rotation
    }
  restoreDevices(w, input.devices)
  w.update(0)
  return true
}
export function persistence(world: World, key: string, storage: Storage, warning: () => void) {
  const prefix = 'loft5:' + encodeURIComponent(key) + ':v'
  const current = prefix + '2',
    legacy = prefix + '1'
  let readOnly = false,
    seen = -1
  function save(force = false) {
    if (readOnly || (!force && seen === world.revision) || world.props.some((p) => p.moving)) return
    try {
      storage.setItem(current, JSON.stringify(snapshot(world)))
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
      if (raw === null) save(true) // Keep the original legacy record intact.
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
        // A tombstone prevents old saves from reappearing after a reset.
        storage.setItem(current, '{"version":2}')
        readOnly = false
        seen = world.revision
        return true
      } catch {
        warning()
        return false
      }
    },
  }
}
