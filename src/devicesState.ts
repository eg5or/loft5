import type { Plan, Furniture } from './types.js'
import { offset, onTop, tread, stationKind, type StationKind, type Loose } from './furniture.js'
import type { World } from './world.js'
import type { Bounds } from './layout.js'

export type Station = {
  o: Furniture
  kind: StationKind
  active: boolean
  progress: number
  bounds: Bounds
}
export type Patch = {
  x: number
  z: number
  y: number
  ml: number
  color: number
  water: boolean
  life: number
}

const finite = (v: unknown, base: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : base
const record = (o: unknown): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o)

export function stationBounds(o: Furniture, open: number): Bounds {
  // Both half-width doors fold outside. Reserve the sweep while moving.
  const reach = open > 0 ? (o.size[0] * 0.5 + 0.026) * Math.sin(open * Math.PI * 0.5) : 0
  const [x, z] = offset(o, (o.size[2] + reach) * 0.5)
  return o.yaw === 90 || o.yaw === 270
    ? { x, z, width: reach, depth: o.size[0] }
    : { x, z, width: o.size[0], depth: reach }
}

function setupThing(p: Loose, residential: boolean) {
  const vessel = p.kind === 'mug' || p.kind === 'bottle'
  const defaults: Record<string, unknown> = !residential
    ? {}
    : vessel
      ? { LiquidContainer: true, Breakable: true }
      : p.kind === 'book'
        ? { Readable: true }
        : p.kind === 'box'
          ? { Flammable: true }
          : p.kind === 'camera'
            ? { Powered: true }
            : {}
  const keys = { ...defaults, ...p.components }
  p.components = keys
  const spec = record(keys.LiquidContainer) ? keys.LiquidContainer : {}
  const mug = p.kind === 'mug'
  const capacity = vessel && keys.LiquidContainer ? finite(spec.capacityML, mug ? 350 : 750, 1, 10000) : 0
  const amount = capacity ? finite(spec.volumeML, Math.min(capacity, mug ? 240 : 595), 0, capacity) : 0
  const flavor = spec.liquid ?? (mug ? 'coffee' : 'water')
  const color =
    flavor === 'coffee' ? 0x552719 : flavor === 'juice' ? 0xf29a28 : flavor === 'tea' ? 0xb55a1c : 0xc2e0ef
  const threshold = record(keys.Breakable) ? keys.Breakable.speed : undefined
  const label =
    typeof keys.Readable === 'string' ? keys.Readable : record(keys.Readable) ? keys.Readable.text : undefined
  return {
    capacity,
    amount,
    color,
    water: color === 0xc2e0ef,
    sealed: capacity > 0 && !mug && spec.sealed !== false,
    lit: false,
    wax: 1,
    page: 0,
    powered: false,
    broken: false,
    cleared: false,
    shots: 0,
    text: typeof label === 'string' ? label.slice(0, 600) : '',
    breakSpeed: keys.Breakable ? finite(threshold, 5.55, 1, 50) : Infinity,
  }
}
export type Thing = ReturnType<typeof setupThing>
export function createDevicesState(plan: Plan, props: Loose[]) {
  const stations = new Map<string, Station>()
  for (const o of plan.objects) {
    const kind = stationKind(o)
    if (kind)
      stations.set(o.id, {
        o,
        kind,
        active: kind !== 'fridge' && !!o.on,
        progress: 0,
        bounds: stationBounds(o, 0),
      })
  }
  const things = new Map<string, Thing>()
  for (const p of props)
    if (p.components || plan.style === 'residence') {
      const state = setupThing(p, plan.style === 'residence')
      if (Object.values(p.components ?? {}).some(Boolean)) things.set(p.id, state)
    }
  return { stations, things, patches: [] as Patch[] }
}

export function supportAt(world: World, x: number, y: number, z: number) {
  let top = 0
  for (const o of world.plan.objects) {
    if (!onTop(o, x, z)) continue
    const h = o.type === 'stairs' ? tread(o, x, z) : o.type === 'sofa' ? o.size[1] * 0.51 : o.size[1]
    if (h <= y + 0.01 && h > top) top = h
  }
  return top
}

export function snapshotDevices(w: World) {
  if (!w.devices.things.size && !w.devices.stations.size) return
  const { stations, things, patches } = w.devices
  return {
    version: 1,
    stations: Object.fromEntries([...stations].map(([id, s]) => [id, s.active])),
    things: Object.fromEntries(
      [...things].map(([id, t]) => {
        const { amount, color, water, sealed, lit, wax, page, powered, broken, cleared, shots } = t
        return [id, { amount, color, water, sealed, lit, wax, page, powered, broken, cleared, shots }]
      }),
    ),
    patches: patches.map((p) => ({ ...p })),
  }
}
export function restoreDevices(w: World, raw: unknown) {
  if (!record(raw) || raw.version !== 1) return
  const { stations, things, patches } = w.devices
  if (record(raw.stations))
    for (const [id, s] of stations) {
      if (typeof raw.stations[id] !== 'boolean' || s.active === raw.stations[id]) continue
      if (w.toggle(id) && s.kind === 'fridge') s.progress = +s.active
    }
  if (record(raw.things))
    for (const p of w.props) {
      const t = things.get(p.id),
        row = raw.things[p.id]
      if (!t || !record(row)) continue
      t.amount = finite(row.amount, t.amount, 0, t.capacity)
      t.color = Math.floor(finite(row.color, t.color, 0, 0xffffff))
      if (typeof row.water === 'boolean') t.water = row.water
      t.sealed = p.kind === 'bottle' && row.sealed !== false
      t.wax = finite(row.wax, 1, 0, 1)
      t.page = Math.floor(finite(row.page, 0, 0, 10000))
      t.shots = Math.floor(finite(row.shots, 0, 0, 1e6))
      t.broken = Number.isFinite(t.breakSpeed) && row.broken === true
      t.cleared = t.broken && row.cleared === true
      p.broken = t.broken
      t.powered = !!p.components?.Powered && row.powered === true && !t.broken
      t.lit = !!p.components?.Flammable && row.lit === true && t.wax > 0 && !t.broken
      if (t.broken) t.amount = 0
    }
  patches.length = 0
  if (Array.isArray(raw.patches))
    for (const p of raw.patches.slice(-36)) {
      if (
        !record(p) ||
        typeof p.x !== 'number' ||
        typeof p.y !== 'number' ||
        typeof p.z !== 'number' ||
        !Number.isFinite(p.x + p.y + p.z)
      )
        continue
      const { x, y, z } = p
      if (
        Math.abs(y - supportAt(w, x, y, z)) > 0.01 ||
        !w.plan.rooms.some(
          (r) => x >= r.at[0] && z >= r.at[1] && x <= r.at[0] + r.size[0] && z <= r.at[1] + r.size[1],
        )
      )
        continue
      const ml = finite(p.ml, 0, 0, 50000)
      const life = finite(p.life, 0, 0, y < 0.054 ? 260 : 83)
      if (ml > 0 && life > 0)
        patches.push({
          x,
          y,
          z,
          ml,
          life,
          color: Math.floor(finite(p.color, 0xc2e0ef, 0, 0xffffff)),
          water: p.water === true,
        })
    }
}
