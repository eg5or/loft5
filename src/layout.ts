import { area, enclosed, fitsEdge, segment } from './architecture.js'
import type { Door, Furniture, Plan, Room, XZ } from './types.js'

export const radius = 0.217
export const wall = 0.04
const gap = 1e-6

export interface Bounds {
  /** Three.js Y rotation in radians, used by oblique walls. */
  angle?: number
  x: number
  z: number
  width: number
  depth: number
}
export interface Wall extends Bounds {
  color: string
  zone: string
  bottom: number
}
export interface Opening extends Door {
  alongX: boolean
  height: number
}
export function footprint({ at: [x, z], size: [w, , d], yaw }: Furniture): Bounds {
  const turn = yaw === 90 || yaw === 270
  return { x, z, width: turn ? d : w, depth: turn ? w : d }
}

export function overlap(a: Bounds, b: Bounds) {
  return (
    Math.abs(a.x - b.x) < (a.width + b.width) * 0.5 - gap &&
    Math.abs(a.z - b.z) < (a.depth + b.depth) * 0.5 - gap
  )
}

export function inside([x, z]: XZ, r: Room, w = 0, d = 0) {
  return (
    x - w >= r.at[0] - gap &&
    x + w <= r.at[0] + r.size[0] + gap &&
    z - d >= r.at[1] - gap &&
    z + d <= r.at[1] + r.size[1] + gap &&
    (!r.outline || enclosed(r.outline, x, z, w, d))
  )
}

// Circle/rectangle clearance from the modular floors of the original workshop.
export function blocked(x: number, z: number, b: Bounds, clearance = radius) {
  let dx = x - b.x,
    dz = z - b.z
  if (b.angle) {
    const c = Math.cos(b.angle),
      s = Math.sin(b.angle)
    const temp = c * dx - s * dz
    dz = s * dx + c * dz
    dx = temp
  }
  const u = Math.max(Math.abs(dx) - b.width * 0.5, 0)
  const v = Math.max(Math.abs(dz) - b.depth * 0.5, 0)
  return u * u + v * v < clearance * clearance
}

// A shared edge can be shorter than either wall in an offset layout.
export function opening(
  door: Door,
  a: Room,
  b: Room,
  ceiling: number,
  report?: (field: string, message: string) => void,
): Opening | null {
  for (const axis of [0, 1] as const) {
    const cross = axis === 0 ? 1 : 0
    const meets = (r: Room, s: Room) => Math.abs(r.at[cross] + r.size[cross] - s.at[cross]) < gap
    const edge = meets(a, b) ? b.at[cross] : meets(b, a) ? a.at[cross] : null
    if (edge === null) continue
    const start = Math.max(a.at[axis], b.at[axis])
    const end = Math.min(a.at[axis] + a.size[axis], b.at[axis] + b.size[axis])
    if (end - start < gap) continue
    const lo = start + door.width / 2 + wall
    const hi = end - door.width / 2 - wall
    if (Math.abs(door.at[cross] - edge) >= gap)
      report?.('.at[' + cross + ']', 'Set this coordinate to ' + edge + ' m on the shared edge')
    else if (lo > hi + gap) report?.('.width', 'Door is too wide for the shared edge. Leave 4 cm at each end')
    else if (door.at[axis] < lo - gap || door.at[axis] > hi + gap)
      report?.(
        '.at[' + axis + ']',
        'Centre on the shared edge between ' +
          +lo.toFixed(6) +
          ' and ' +
          +hi.toFixed(6) +
          ' m (4 cm clearance)',
      )
    else if (
      ![a, b].every((r) =>
        fitsEdge(r, axis, edge, door.at[axis] - door.width / 2 - wall, door.at[axis] + door.width / 2 + wall),
      )
    )
      report?.('.at', 'A cut requires a straight, shared edge of both outlines')
    else return { ...door, alongX: axis === 0, height: Math.min(ceiling - 0.1, 2.18) }
    return null
  }
  report?.('.between', 'The two rooms must have a shared edge')
  return null
}

export function doorBounds(d: Opening, width = d.width, offset = 0): Bounds {
  const [x, z] = d.at
  return d.alongX
    ? { x: x + offset, z, width, depth: 0.056 }
    : { x, z: z + offset, width: 0.056, depth: width }
}

// Each room owns its half of a party wall, so both faces may be painted independently.
export function wallsFor(plan: Plan, doors: Opening[]) {
  const walls: Wall[] = []
  for (const r of plan.rooms) {
    if (r.outline) {
      const path = r.outline,
        offset = (Math.sign(area(path)) * wall) / 2
      for (let j = 0; j < path.length; j++) {
        const a = path[j],
          b = path[(j + 1) % path.length]
        const axis = Math.abs(a[0] - b[0]) < gap ? 1 : 0,
          cross = 1 - axis
        function addSpan(u: XZ, v: XZ, bottom = 0) {
          const { yaw, ...shape } = segment(u, v, wall, offset)
          if (shape.width > gap)
            walls.push({ ...shape, angle: yaw, zone: r.id, color: r.wall ?? '#e9e3da', bottom })
        }
        const sign = Math.sign(b[axis] - a[axis])
        let cursor = a
        if (Math.abs(a[cross] - b[cross]) < gap) {
          for (const d of doors
            .filter(
              (d) =>
                d.between.includes(r.id) &&
                d.alongX === (axis === 0) &&
                Math.abs(a[cross] - d.at[cross]) < gap &&
                sign * (d.at[axis] - a[axis]) > 0 &&
                sign * (b[axis] - d.at[axis]) > 0,
            )
            .sort((l, r) => sign * (l.at[axis] - r.at[axis]))) {
            const left: XZ = [...d.at],
              right: XZ = [...d.at]
            left[axis] -= (sign * d.width) / 2
            right[axis] += (sign * d.width) / 2
            addSpan(cursor, left)
            addSpan(left, right, d.height)
            cursor = right
          }
        }
        addSpan(cursor, b)
      }
      continue
    }
    for (const axis of [0, 1] as const) {
      const cross = axis === 0 ? 1 : 0
      for (const sign of [-1, 1]) {
        const edge = r.at[cross] + (sign > 0 ? r.size[cross] : 0)
        const center = edge - sign * wall * 0.5
        function add(left: number, right: number, bottom = 0) {
          const length = right - left,
            mid = (right + left) * 0.5
          if (length <= gap) return
          const box =
            axis === 0
              ? { x: mid, z: center, width: length, depth: wall }
              : { x: center, z: mid, width: wall, depth: length }
          walls.push({ ...box, zone: r.id, color: r.wall ?? '#e9e3da', bottom })
        }
        let start = r.at[axis]
        for (const d of doors
          .filter(
            (d) =>
              d.between.includes(r.id) && d.alongX === (axis === 0) && Math.abs(d.at[cross] - edge) < gap,
          )
          .sort((a, b) => a.at[axis] - b.at[axis])) {
          const left = d.at[axis] - d.width / 2
          add(start, left)
          start = left + d.width
          add(left, start, d.height)
        }
        add(start, r.at[axis] + r.size[axis])
      }
    }
  }
  return walls
}
