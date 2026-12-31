import type { Furniture, Plan, Prop, XZ } from './types.js'
import { catalog } from './collection.js'
import { offset } from './furniture.js'
import { blocked, footprint, inside, overlap } from './layout.js'
import { passages, problem } from './edit.js'
import { propSpecs, placeProp } from './edit-props.js'

// Metres from a wall. Local X runs along it, local Z points into the room.
// The first piece anchors the group. Other pieces may be omitted in a tight space.
type Piece = [
  string,
  number,
  number,
  Partial<Pick<Furniture, 'size' | 'color' | 'on' | 'pillows' | 'blanket' | 'yaw'>>?,
  Prop['kind']?,
]
const groups: Record<string, Piece[]> = {
  living: [
    ['sofa.lagoon', 0, 0.6, { size: [2.38, 0.88, 1.02], pillows: 3, blanket: true }],
    ['table.travertine', 0, 1.97, { size: [1.24, 0.354, 0.69] }, 'book'],
    ['light.floor', 1.57, 0.54, { on: true }],
    ['plant.monstera', -1.6, 0.6],
    ['table.pedestal', -1.51, 1.19, {}, 'mug'],
  ],
  office: [
    ['desk.writer', 0, 0.45, { size: [1.78, 0.77, 0.73] }, 'mug'],
    ['chair.dine', 0, 1.36, { yaw: 180 }],
    ['shelf.library', 1.59, 0.26],
    ['light.paper', -1.22, 0.47, { on: true }],
    ['plant.fern', 1.18, 0.93],
  ],
  bedroom: [
    ['bed.platform', 0, 1.15, { size: [1.73, 0.61, 2.13], blanket: true }],
    ['table.pedestal', 1.2, 0.43, {}, 'book'],
    ['light.paper', -1.21, 0.47, { on: true }],
    ['plant.sansevieria', 1.27, 1.31],
  ],
  kitchen: [
    ['kitchen.sink', 0, 0.42, { size: [1.63, 0.91, 0.665] }],
    ['kitchen.range', -1.407, 0.42],
    ['kitchen.island', 0, 2.04, { size: [1.58, 0.918, 0.765] }, 'bottle'],
    ['plant.olive', 1.24, 0.51],
    ['light.paper', 1.31, 1.94, { on: true }],
  ],
  bath: [
    ['bath.vanity', 0, 0.34, { size: [1.14, 0.87, 0.51] }],
    ['bath.wc', -0.98, 0.42],
    ['plant.spathiphyllum', 0.92, 0.37],
  ],
}
export const roomPresets = Object.keys(groups)
const round = (v: number) => Math.round(v * 1000) / 1000

/** A tentative arrangement. Coordinates and room roles are never inferred as measured facts. */
export function furnish(source: Plan, roomId: string, role: string) {
  const room = source.rooms.find((r) => r.id === roomId)
  if (!room) throw Error('Комната не найдена')
  if (!Object.hasOwn(groups, role)) throw Error('Выберите назначение комнаты')
  const pieces = groups[role]
  const ids = new Set(
    [
      ...source.rooms,
      ...source.doors,
      ...source.objects,
      ...(source.windows ?? []),
      ...(source.props ?? []),
    ].map((o) => o.id),
  )
  let seq = 1
  const next = () => {
    while (ids.has('set-' + seq)) seq++
    return 'set-' + seq++
  }
  const furniture = pieces.map(([asset, , , props]) => {
    const ref = catalog.find((s) => s.asset === asset)!
    return {
      id: next(),
      asset,
      type: ref.type,
      at: [0, 0] as XZ,
      size: [...(props?.size ?? ref.size)] as Furniture['size'],
      ...props,
    }
  })
  const walls = ['north', 'east', 'south', 'west']
  const bounds = source.objects.map(footprint)
  for (const p of source.props ?? [])
    bounds.push({ x: p.at[0], z: p.at[1], width: p.size[0], depth: p.size[2] })
  const doors = source.doors.filter((d) => d.between.includes(roomId))
  const candidates: { score: number; added: Furniture[] }[] = []
  const [x, z] = room.at,
    [w, d] = room.size
  for (const [index, yaw] of ([0, 90, 180, 270] as const).entries()) {
    const origin: XZ = [
      [x + w / 2, z],
      [x + w, z + d / 2],
      [x + w / 2, z + d],
      [x, z + d / 2],
    ][index] as XZ
    const width = index % 2 ? d : w
    const available = (width - furniture[0].size[0]) / 2 - 0.09
    if (available < 0) continue
    for (const shift of [0, -0.33, 0.33, -0.67, 0.67, -1, 1]) {
      const added: Furniture[] = []
      let score = 0
      for (const [i, base] of furniture.entries()) {
        if (i && !added.length) break
        const local = pieces[i][1] + shift * available
        const at = offset({ ...base, yaw, at: origin }, pieces[i][2], local).map(round) as XZ
        const o = { ...base, at, yaw: ((yaw + (base.yaw ?? 0)) % 360) as Furniture['yaw'] }
        const b = footprint(o)
        if (o.size[1] > source.height - 0.02 || !inside(at, room, b.width / 2 + 0.065, b.depth / 2 + 0.065))
          continue
        if (
          blocked(...source.spawn.at, b, 0.34) ||
          doors.some((door) => blocked(...door.at, b, door.width * 0.5 + 0.34))
        )
          continue
        if (bounds.some((t) => overlap(t, b)) || added.some((t) => overlap(footprint(t), b))) continue
        const inWindow = (source.windows ?? []).some(
          (a) =>
            a.room === roomId &&
            a.side === walls[index] &&
            a.sill < o.size[1] &&
            Math.abs(a.offset - (index % 2 ? at[1] - z : at[0] - x)) < (a.width + o.size[0]) * 0.5 + 0.06,
        )
        if (inWindow && (o.type === 'shelf' || o.asset.startsWith('kitchen.'))) continue
        score += (i === 0 ? 10 : i === 1 ? 4 : 1) - (inWindow && !o.asset.startsWith('plant.') ? 0.55 : 0)
        added.push(o)
      }
      if (added.length) candidates.push({ score: score - Math.abs(shift) * 0.36, added })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  let attempted = 0
  for (const { added } of candidates) {
    const trial = { ...source, objects: [...source.objects, ...added] }
    if (problem(trial)) continue
    // Avoid a long input stall on unusual plans.
    if (++attempted > 6) break
    if (passages(trial)) continue
    const props: Prop[] = []
    for (const o of added) {
      const kind = pieces[furniture.findIndex((p) => p.id === o.id)][4]
      if (!kind) continue
      const { name: _, ...preset } = propSpecs.find((s) => s.kind === kind)!
      const at = offset(o, 0, o.size[0] > 0.7 ? -o.size[0] * 0.28 : 0)
      try {
        const prop = placeProp(trial, { ...preset, id: next(), at }, at)
        if (Math.abs((prop.y ?? 0) - o.size[1]) < 0.001) props.push(prop)
      } catch {
        /* Keep the table empty if the prop would overhang. */
      }
    }
    const result = structuredClone({
      ...trial,
      ...(props.length ? { props: [...(source.props ?? []), ...props] } : {}),
    })
    if (problem(result)) continue
    return {
      plan: result,
      objects: added.map((o) => o.id),
      props: props.map((o) => o.id),
      skipped: furniture.filter((o) => !added.some((p) => o.id === p.id)).map((o) => o.asset),
    }
  }
  throw Error(
    'Для этой группы нет места с проходом. Выберите другую комнату или добавляйте по одному предмету.',
  )
}
