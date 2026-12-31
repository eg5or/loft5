import { checkStructure, sections, validOutline, fitsEdge, clashes } from './architecture.js'
import { hasMaterial } from './finishes.js'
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
  if (data.id !== undefined && (typeof data.id !== 'string' || !data.id.trim() || data.id.length > 120))
    issue('id', 'Use a project name of 1–120 characters')
  if (data.clutter !== undefined && !number(data.clutter, 0, 1))
    issue('clutter', 'Use a fraction from 0 to 1')
  if (data.seed !== undefined && !Number.isSafeInteger(data.seed)) issue('seed', 'Expected integer seed')
  if (data.style !== undefined && typeof data.style !== 'string') issue('style', 'Expected a style name')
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
        if (o.floorType !== undefined && !['wood', 'tile', 'concrete'].includes(String(o.floorType)))
          issue(path + '.floorType', 'Unknown floor type')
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
        if (!['table', 'sofa', 'lamp', 'box', 'shelf', 'cabinet', 'stairs'].some((t) => t === o.type))
          issue(path + '.type', 'Unknown furniture type')
        if (!tuple(o.size, 3, 0.05, 100)) issue(path + '.size', 'Expected [width,height,depth] in metres')
        if (o.yaw !== undefined && ![0, 90, 180, 270].some((y) => y === o.yaw))
          issue(path + '.yaw', 'Use quarter turns in degrees')
        if (!color(o.color)) issue(path + '.color', 'Use a #rrggbb colour')
        if (
          o.asset !== undefined &&
          (typeof o.asset !== 'string' || !/^[a-z][a-z0-9._-]{0,80}$/i.test(o.asset))
        )
          issue(path + '.asset', 'Expected an asset key')
        if (o.base !== undefined && !number(o.base, 0, 100)) issue(path + '.base', 'Expected a deck height')
        if (o.wear !== undefined && !number(o.wear, 0, 1)) issue(path + '.wear', 'Expected 0 to 1')
        if (o.material !== undefined && !hasMaterial(o.material))
          issue(path + '.material', 'Unknown material')
        if (o.pillows !== undefined && (!number(o.pillows, 0, 12) || !Number.isInteger(o.pillows)))
          issue(path + '.pillows', 'Expected 0–12')
        if (o.blanket !== undefined && typeof o.blanket !== 'boolean')
          issue(path + '.blanket', 'Expected boolean')
        if (
          o.railings !== undefined &&
          (o.type !== 'stairs' ||
            typeof o.railings !== 'boolean' ||
            (o.railings && tuple(o.size, 3) && (o.size as number[])[0] < 0.64))
        )
          issue(path + '.railings', 'Expected a boolean on stairs at least 64 cm wide')
        if (o.climbable !== undefined && typeof o.climbable !== 'boolean')
          issue(path + '.climbable', 'Expected boolean')
        if (o.on !== undefined && typeof o.on !== 'boolean') issue(path + '.on', 'Expected a boolean')
      }
    }
  }
  if (issues.length) return issues
  const p = data as unknown as Plan
  p.rooms.forEach((r, i) => {
    if (!validOutline(r))
      issue('rooms[' + i + '].outline', 'Expected a simple polygon of 3–256 vertices within at/size')
  })
  if (p.rooms.reduce((n, r) => n + (r.outline?.length ?? 0), 0) > 8192)
    issue('rooms', 'Too many outline vertices')
  if (issues.length) return issues
  checkStructure(p, ids, issue)
  if (issues.length) return issues
  const { pieces, lifts } = sections(p.architecture, p.height)
  const shafts = lifts.map((l) => ({ ...l.platform, top: l.max + 1.78 }))
  shafts.forEach((shaft, i) => {
    if (
      pieces.some((q) => q.kind !== 'lift' && clashes(q, shaft, 0, shaft.top)) ||
      shafts.some((other, j) => i !== j && clashes(other, shaft, 0, shaft.top))
    )
      issue('architecture.lifts[' + i + ']', 'Lift shaft must be clear')
  })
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
    const other = doors.find((d) => overlap(doorBounds(cut), doorBounds(d)))
    if (other)
      issue(path, 'Overlapping opening with doors[' + p.doors.findIndex((d) => d.id === other.id) + ']')
    else doors.push(cut)
  })
  if (issues.length) return issues
  const boxes = p.objects.map(footprint)
  p.objects.forEach((obj, i) => {
    const box = boxes[i]!
    if (
      (obj.base ?? 0) + obj.size[1] > p.height ||
      !p.rooms.some((r) => inside(obj.at, r, box.width / 2 + 0.04, box.depth / 2 + 0.04))
    )
      issue('objects[' + i + ']', 'Furniture must fit inside the room and clear its 4 cm walls')
    const base = obj.base ?? 0,
      top = base + obj.size[1]
    if (
      base &&
      !pieces.some(
        (q) =>
          q.kind === 'deck' &&
          Math.abs(q.top - base) < 1e-6 &&
          Math.abs(box.x - q.x) + box.width / 2 <= q.width / 2 + 1e-6 &&
          Math.abs(box.z - q.z) + box.depth / 2 <= q.depth / 2 + 1e-6,
      )
    )
      issue('objects[' + i + '].base', 'Place the entire footprint on the supporting deck')
    if (pieces.some((q) => clashes(q, box, base, top)) || shafts.some((q) => clashes(q, box, base, top)))
      issue('objects[' + i + ']', 'Furniture intersects architectural structure')
    const j = boxes.findIndex(
      (b, j) =>
        j < i &&
        overlap(box, b) &&
        (p.objects[j].base ?? 0) < top - 1e-6 &&
        (p.objects[j].base ?? 0) + p.objects[j].size[1] > base + 1e-6,
    )
    if (j >= 0) issue('objects[' + i + ']', 'Overlaps objects[' + j + ']')
  })
  if (issues.length) return issues
  for (const collection of ['windows', 'props'] as const) {
    const rows = data[collection]
    if (rows === undefined) continue
    if (!Array.isArray(rows) || rows.length > 512) {
      issue(collection, 'Expected up to 512 entries')
      continue
    }
    rows.forEach((v, i) => {
      const key = collection + '[' + i + ']'
      if (!record(v)) {
        issue(key, 'Expected an object')
        return
      }
      if (typeof v.id !== 'string' || !v.id.trim() || ids.has(v.id))
        issue(key + '.id', 'Expected a unique id')
      else ids.add(v.id)
      if (collection === 'windows') {
        const r = rooms.get(v.room as string)
        if (!r || !['north', 'south', 'east', 'west'].some((s) => s === v.side)) {
          issue(key, 'Window requires room and side')
          return
        }
        const axis = v.side === 'north' || v.side === 'south' ? 0 : 1,
          cross = 1 - axis
        if (
          !number(v.offset, 0) ||
          !number(v.width, 0.2) ||
          !number(v.height, 0.2) ||
          !number(v.sill, 0) ||
          v.height + v.sill > p.height - 0.04 ||
          v.offset - v.width / 2 < 0.04 ||
          v.offset + v.width / 2 > r.size[axis] - 0.04
        ) {
          issue(key, 'Window must fit its wall')
          return
        }
        const edge = r.at[cross] + (v.side === 'south' || v.side === 'east' ? r.size[cross] : 0)
        const center = r.at[axis] + v.offset
        if (!fitsEdge(r, axis, edge, center - v.width / 2, center + v.width / 2))
          issue(key, 'Window needs a straight outer segment')
        if (
          p.rooms.some(
            (q) =>
              q !== r &&
              edge >= q.at[cross] - 1e-6 &&
              edge <= q.at[cross] + q.size[cross] + 1e-6 &&
              Math.abs(q.at[axis] + q.size[axis] / 2 - center) < (q.size[axis] + (v.width as number)) / 2,
          )
        )
          issue(key, 'Window must face outside')
        const clash = p
          .windows!.slice(0, i)
          .findIndex(
            (w) =>
              w?.room === r.id &&
              w?.side === v.side &&
              w.sill + w.height + 0.05 > (v.sill as number) &&
              (v.sill as number) + (v.height as number) + 0.05 > w.sill &&
              Math.abs(w.offset - (v.offset as number)) < (w.width + (v.width as number)) / 2 + 0.05,
          )
        if (clash >= 0) issue(key, 'Overlaps windows[' + clash + ']')
      } else {
        if (v.components !== undefined && !record(v.components))
          issue(key + '.components', 'Expected a component record')
        if (v.material !== undefined && !hasMaterial(v.material)) issue(key + '.material', 'Unknown material')
        if (!['mug', 'bottle', 'book', 'camera', 'crate', 'box'].some((k) => k === v.kind))
          issue(key + '.kind', 'Unknown shape')
        if (!tuple(v.at, 2) || !tuple(v.size, 3, 0.018, 1.2) || !number(v.y ?? 0, 0, p.height)) {
          issue(key, 'Expected at, size and optional base height y')
          return
        }
        if (
          !color(v.color) ||
          !number(v.mass ?? 1, 0.005, 60) ||
          !number(v.bounce ?? 0, 0, 1) ||
          !number(v.friction ?? 0.6, 0, 2)
        )
          issue(key, 'Invalid colour or physical coefficients')
      }
    })
  }
  if (issues.some((i) => i.path.startsWith('props'))) return issues
  for (const [i, o] of p.objects.entries()) {
    if (
      o.type === 'stairs' &&
      ((o.base ?? 0) + o.size[1] + 1.8 > p.height || o.size[2] / Math.ceil(o.size[1] / 0.18) < 0.16)
    )
      issue('objects[' + i + ']', 'Not enough stair run or headroom')
  }
  for (const [i, o] of (p.props ?? []).entries()) {
    const b = { x: o.at[0], z: o.at[1], width: o.size[0], depth: o.size[2] },
      y = o.y ?? 0
    const support = boxes.findIndex(
      (a, k) =>
        Math.abs(y - (p.objects[k].base ?? 0) - p.objects[k].size[1]) < 0.001 &&
        ['table', 'cabinet', 'box'].includes(p.objects[k].type) &&
        Math.abs(b.x - a.x) + b.width / 2 <= a.width / 2 + 0.001 &&
        Math.abs(b.z - a.z) + b.depth / 2 <= a.depth / 2 + 0.001,
    )
    if (
      y + o.size[1] > p.height ||
      !p.rooms.some((r) => inside(o.at, r, b.width / 2 + 0.04, b.depth / 2 + 0.04)) ||
      (y > 0.001 &&
        support === -1 &&
        !pieces.some(
          (q) =>
            q.kind === 'deck' &&
            Math.abs(q.top - y) < 0.001 &&
            Math.abs(q.x - b.x) + b.width / 2 <= q.width / 2 &&
            Math.abs(q.z - b.z) + b.depth / 2 <= q.depth / 2,
        )) ||
      pieces.some((q) => clashes(q, b, y, y + o.size[1])) ||
      shafts.some((q) => clashes(q, b, y, y + o.size[1])) ||
      boxes.some(
        (a, k) =>
          k !== support &&
          overlap(a, b) &&
          y < (p.objects[k].base ?? 0) + p.objects[k].size[1] - 0.001 &&
          y + o.size[1] > (p.objects[k].base ?? 0) + 0.001,
      )
    )
      issue('props[' + i + '].at', 'Needs an unobstructed floor or a matching surface and y')
    const clash = p
      .props!.slice(0, i)
      .findIndex(
        (a) =>
          overlap(b, { x: a.at[0], z: a.at[1], width: a.size[0], depth: a.size[2] }) &&
          (a.y ?? 0) < y + o.size[1] &&
          y < (a.y ?? 0) + a.size[1],
      )
    if (clash >= 0) issue('props[' + i + ']', 'Overlaps props[' + clash + ']')
  }
  const [x, z] = p.spawn.at
  if (
    !p.rooms.some((r) => inside(p.spawn.at, r)) ||
    boxes.some((b, i) => (p.objects[i].base ?? 0) < 1.78 && blocked(x, z, b)) ||
    pieces.some((q) => q.kind !== 'lift' && clashes(q, { x, z, width: 0.434, depth: 0.434 }, 0, 1.78)) ||
    doors.some((d) => !d.open && blocked(x, z, doorBounds(d))) ||
    wallsFor(p, doors).some((b) => b.bottom === 0 && blocked(x, z, b))
  )
    issue('spawn.at', 'Player must start on clear floor')
  return issues
}
