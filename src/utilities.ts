import { inside } from './layout.js'
import { point } from './twinState.js'
import type { Plan, Room, XZ } from './types.js'

export type UtilityKind = 'electric' | 'water' | 'ventilation'
export type UtilityRoute = {
  id: string
  kind: UtilityKind
  label: string
  source: string
  /** The author attests to a measurement and states its uncertainty in metres. */
  measured: true
  precision: number
  points: XZ[]
} & ({ height: number; depth?: never } | { depth: number; height?: never })

/** Separate from the portable scene. Coordinates and offsets are in metres. */
export interface UtilityMap {
  version: 1
  units: 'm'
  planId: string
  routes: UtilityRoute[]
}

function boundary({ at: [x, z], size: [w, d], outline }: Room): XZ[] {
  return (
    outline ?? [
      [x, z],
      [x + w, z],
      [x + w, z + d],
      [x, z + d],
    ]
  )
}

// A segment can leave the plan between valid endpoints, even within a single
// concave room. Membership is constant between successive boundary crossings.
function covered([x, z]: XZ, [u, v]: XZ, rooms: Room[]) {
  const dx = u - x,
    dz = v - z
  const cuts = [0, 1]
  for (const room of rooms) {
    const edge = boundary(room)
    for (let i = 0; i < edge.length; i++) {
      const [a, b] = edge[i],
        [c, d] = edge[(i + 1) % edge.length]
      const det = dx * (d - b) - dz * (c - a)
      if (!det) continue
      const t = ((a - x) * (d - b) - (b - z) * (c - a)) / det
      const s = ((a - x) * dz - (b - z) * dx) / det
      if (t > 0 && t < 1 && s >= -1e-9 && s <= 1 + 1e-9) cuts.push(t)
    }
  }
  cuts.sort((a, b) => a - b)
  for (let i = 1; i < cuts.length; i++) {
    const t = (cuts[i - 1] + cuts[i]) / 2
    if (!rooms.some((room) => inside([x + dx * t, z + dz * t], room))) return false
  }
  return true
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 120 && !!value.trim()
}

/** Validate parsed JSON against an already validated plan. Returns a detached
 * copy. Never add utility data to the plan or modify simulation state. */
export function readUtilities(plan: Plan, data: unknown): UtilityMap {
  if (!record(data) || data.version !== 1 || data.units !== 'm')
    throw Error('Expected utility map version 1 in metres')
  if (!text(plan.id) || data.planId !== plan.id) throw Error('Expected matching planId')
  if (!Array.isArray(data.routes) || !data.routes.length || data.routes.length > 128)
    throw Error('Expected 1–128 routes')
  const ids = new Set<string>()
  const routes: UtilityRoute[] = []
  let total = 0
  for (const [i, route] of data.routes.entries()) {
    const path = 'routes[' + i + ']'
    if (!record(route)) throw Error(path + ' must be an object')
    const { id, kind, label, source, measured, precision, height, depth } = route
    if (!text(id) || ids.has(id)) throw Error(path + '.id must be unique')
    ids.add(id)
    if (kind !== 'electric' && kind !== 'water' && kind !== 'ventilation')
      throw Error(path + '.kind must be electric, water or ventilation')
    if (!text(label) || !text(source)) throw Error(path + ' requires label and source')
    if (measured !== true) throw Error(path + '.measured must explicitly confirm a measurement')
    if (typeof precision !== 'number' || !Number.isFinite(precision) || precision <= 0)
      throw Error(path + '.precision must be a positive uncertainty in metres')
    const points: XZ[] = []
    if (!Array.isArray(route.points) || route.points.length < 2 || (total += route.points.length) > 4096)
      throw Error(path + '.points must have at least two vertices, up to 4096 total')
    for (const [j, p] of route.points.entries()) {
      if (!point(p) || !plan.rooms.some((room) => inside(p, room)))
        throw Error(path + '.points[' + j + '] must be [x,z] inside the plan')
      const last = points.at(-1)
      if (last && last[0] === p[0] && last[1] === p[1])
        throw Error(path + '.points[' + j + '] repeats the previous vertex')
      if (last && !covered(last, p, plan.rooms))
        throw Error(path + '.points[' + j + '] segment leaves the plan')
      points.push([p[0], p[1]])
    }
    const base = { id, kind, label, source, measured, precision, points } as const
    if (depth === undefined && typeof height === 'number' && height >= 0 && height <= plan.height)
      routes.push({ ...base, height })
    else if (height === undefined && typeof depth === 'number' && depth > 0 && depth <= plan.height)
      routes.push({ ...base, depth })
    else throw Error(path + ' requires either height or depth within one storey')
  }
  return { version: 1, units: 'm', planId: plan.id, routes }
}
