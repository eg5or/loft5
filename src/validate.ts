import { blocked, doorBounds, footprint, inside, opening, overlap, wallsFor } from './layout.js'
import type { Opening } from './layout.js'
import type { Issue, Plan, Room } from './types.js'

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const number = (v: unknown, min = -10000, max = 10000): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const color = (v: unknown) => v === undefined || (typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v))
const tuple = (v: unknown, length: number, min?: number, max?: number) =>
  Array.isArray(v) && v.length === length && [...v].every((n) => number(n, min, max))
const roomBounds = ({ at: [x, z], size: [width, depth] }: Room) => ({
  x: x + width / 2,
  z: z + depth / 2,
  width,
  depth,
})

/** Input is JSON data. Diagnostics point to the source entry, never to generated geometry. */
export function validate(data: unknown): Issue[] {
  const issues: Issue[] = []
  function issue(path: string, message: string) {
    issues.push({ path, message })
  }
  if (!record(data)) return [{ path: '$', message: 'Expected a space object' }]
  if (data.version !== 1) issue('version', 'Expected version 1')
  if (data.units !== 'm') issue('units', 'Dimensions must be in metres (m)')
  if (!number(data.height, 2.1, 100)) issue('height', 'Expected a ceiling height of 2.1–100 m')
  if (
    !record(data.spawn) ||
    !tuple(data.spawn.at, 2) ||
    !number(data.spawn.yaw) ||
    (data.spawn.pitch !== undefined && !number(data.spawn.pitch, -85, 85))
  )
    issue('spawn', 'Expected at: [x,z], yaw and optional pitch between -85 and 85 degrees')
  const ids = new Set<string>()
  for (const kind of ['rooms', 'doors', 'objects'] as const) {
    const list = data[kind]
    if (!Array.isArray(list) || (kind === 'rooms' && !list.length) || list.length > 2048) {
      issue(kind, 'Expected an array of up to 2048 entries and at least one room')
      continue
    }
    for (const [i, o] of list.entries()) {
      const path = kind + '[' + i + ']'
      if (!record(o)) {
        issue(path, 'Expected an object')
        continue
      }
      if (typeof o.id !== 'string' || !o.id.trim() || ids.has(o.id))
        issue(path + '.id', 'Expected a unique nonempty string')
      else ids.add(o.id)
      if (!tuple(o.at, 2)) issue(path + '.at', 'Expected [x,z] in metres')
      if (kind === 'rooms') {
        if (!tuple(o.size, 2, 0.6, 1000)) issue(path + '.size', 'Expected width and depth of 0.6–1000 m')
        if (!color(o.wall) || !color(o.floor)) issue(path, 'Use #rrggbb colours')
      } else if (kind === 'doors') {
        if (!number(o.width, 0.6, 10)) issue(path + '.width', 'Expected width of 0.6–10 m')
        if (
          !Array.isArray(o.between) ||
          o.between.length !== 2 ||
          typeof o.between[0] !== 'string' ||
          typeof o.between[1] !== 'string' ||
          o.between[0] === o.between[1]
        )
          issue(path + '.between', 'Reference two different room ids')
        if (o.open !== undefined && typeof o.open !== 'boolean') issue(path + '.open', 'Expected a boolean')
      } else {
        if (!['table', 'sofa', 'lamp', 'box', 'shelf'].some((t) => t === o.type))
          issue(path + '.type', 'Unknown furniture type')
        if (!tuple(o.size, 3, 0.05, 100)) issue(path + '.size', 'Expected [width,height,depth] in metres')
        if (o.yaw !== undefined && ![0, 90, 180, 270].some((y) => y === o.yaw))
          issue(path + '.yaw', 'Use quarter turns in degrees')
        if (!color(o.color)) issue(path + '.color', 'Use a #rrggbb colour')
        if (o.on !== undefined && typeof o.on !== 'boolean') issue(path + '.on', 'Expected a boolean')
      }
    }
  }
  if (issues.length) return issues
  const p = data as unknown as Plan
  const rooms = new Map(p.rooms.map((r) => [r.id, r]))
  const bounds = p.rooms.map(roomBounds)
  bounds.forEach((b, i) => {
    const j = bounds.findIndex((e, j) => j < i && overlap(b, e))
    if (j >= 0) issue('rooms[' + i + ']', 'Overlaps rooms[' + j + ']')
  })
  const doors: Opening[] = []
  p.doors.forEach((d, i) => {
    const a = rooms.get(d.between[0]),
      b = rooms.get(d.between[1])
    const path = 'doors[' + i + ']'
    if (!a || !b) return issue(path + '.between', 'Unknown room id')
    const cut = opening(d, a, b, p.height, (field, message) => issue(path + field, message))
    if (!cut) return
    if (doors.some((other) => overlap(doorBounds(cut), doorBounds(other))))
      issue(path, 'Overlapping door openings')
    else doors.push(cut)
  })
  if (issues.length) return issues
  const boxes = p.objects.map(footprint)
  p.objects.forEach((obj, i) => {
    const box = boxes[i]!
    if (
      obj.size[1] > p.height ||
      !p.rooms.some((r) => inside(obj.at, r, box.width / 2 + 0.04, box.depth / 2 + 0.04))
    )
      issue('objects[' + i + ']', 'Furniture must fit inside the room and clear its 4 cm walls')
    const j = boxes.findIndex((b, j) => j < i && overlap(box, b))
    if (j >= 0) issue('objects[' + i + ']', 'Overlaps objects[' + j + ']')
  })
  const [x, z] = p.spawn.at
  if (
    !p.rooms.some((r) => inside(p.spawn.at, r)) ||
    boxes.some((b) => blocked(x, z, b)) ||
    doors.some((d) => !d.open && blocked(x, z, doorBounds(d))) ||
    wallsFor(p, doors).some((b) => b.bottom === 0 && blocked(x, z, b))
  )
    issue('spawn.at', 'Player must start on clear floor')
  return issues
}
