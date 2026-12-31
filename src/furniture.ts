import type { Furniture, Prop, Plan, XZ } from './types.js'
import { footprint, inside, overlap, type Bounds } from './layout.js'
export const stationKinds = [
  'fridge',
  'tv',
  'monitor',
  'tablet',
  'computer',
  'phone',
  'speaker',
  'printer',
  'coffee',
  'panel',
  'lift',
  'fan',
] as const
export type StationKind = (typeof stationKinds)[number]
export function stationKind(o: Furniture) {
  if (o.type !== 'box') return
  return stationKinds.find((kind) => o.asset === 'appliance.' + kind)
}

export type Loose = Prop & {
  x: number
  y: number
  z: number
  mass: number
  rotation: [number, number, number, number]
  moving: boolean
  broken?: boolean
}
export function loose(p: Prop): Loose {
  const defaults = { bottle: 0.57, book: 0.36, mug: 0.32, camera: 0.72, crate: 7.8, box: 1 }
  return {
    ...p,
    x: p.at[0],
    z: p.at[1],
    y: (p.y ?? 0) + p.size[1] / 2,
    mass: p.mass ?? defaults[p.kind],
    rotation: [0, 0, 0, 1],
    moving: false,
  }
}
export const front = (o: Furniture): XZ => {
  const a = (-(o.yaw ?? 0) * Math.PI) / 180
  return [Math.sin(a), Math.cos(a)]
}
export function offset(o: Furniture, d: number, lateral = 0): XZ {
  const [x, z] = front(o)
  return [o.at[0] + x * d + z * lateral, o.at[1] + z * d - x * lateral]
}
export function onTop(o: Furniture, x: number, z: number) {
  const b = footprint(o)
  return Math.abs(x - b.x) <= b.width / 2 && Math.abs(z - b.z) <= b.depth / 2
}
export function steps(o: Furniture) {
  return Math.ceil(o.size[1] / 0.18)
}
export function tread(o: Furniture, x: number, z: number) {
  if (!onTop(o, x, z)) return 0
  if (o.type !== 'stairs') return o.climbable ? (o.base ?? 0) + o.size[1] : 0
  const [dx, dz] = front(o)
  const fraction = 0.5 - ((x - o.at[0]) * dx + (z - o.at[1]) * dz) / o.size[2]
  return (o.base ?? 0) + (Math.min(steps(o), 1 + Math.floor(fraction * steps(o))) * o.size[1]) / steps(o)
}
export function drawersAt(o: Furniture, progress: number): Bounds {
  const reach = o.size[2] * 0.74 * progress
  const [x, z] = offset(o, (o.size[2] + reach) * 0.5)
  const turn = o.yaw === 90 || o.yaw === 270
  return { x, z, width: turn ? reach : o.size[0], depth: turn ? o.size[0] : reach }
}
export function propBox(p: Loose): Bounds & { height: number } {
  const [x, y, z, w] = p.rotation,
    [a, b, c] = p.size
  return {
    x: p.x,
    z: p.z,
    width:
      Math.abs(1 - 2 * (y * y + z * z)) * a +
      2 * Math.abs(x * y - w * z) * b +
      2 * Math.abs(x * z + w * y) * c,
    height:
      2 * Math.abs(x * y + w * z) * a +
      Math.abs(1 - 2 * (x * x + z * z)) * b +
      2 * Math.abs(y * z - w * x) * c,
    depth:
      2 * Math.abs(x * z - w * y) * a +
      2 * Math.abs(y * z + w * x) * b +
      Math.abs(1 - 2 * (x * x + y * y)) * c,
  }
}
export function placement(
  plan: Plan,
  props: Loose[],
  held: Loose,
  x: number,
  z: number,
  support?: string,
  feet = 0,
) {
  const [w, h, d] = held.size
  let y = 0
  if (support) {
    const o = plan.objects.find((o) => o.id === support)
    if (!o || !['box', 'cabinet', 'table'].includes(o.type)) return null
    const a = footprint(o)
    if (Math.abs(x - a.x) + w / 2 > a.width / 2 + 0.001 || Math.abs(z - a.z) + d / 2 > a.depth / 2 + 0.001)
      return null
    y = (o.base ?? 0) + o.size[1]
  } else {
    for (const q of plan.architecture?.decks ?? [])
      if (
        q.top > y &&
        q.top <= feet + 0.205 &&
        Math.abs(x - q.at[0]) + w / 2 <= q.size[0] / 2 &&
        Math.abs(z - q.at[1]) + d / 2 <= q.size[1] / 2
      )
        y = q.top
  }
  const b = { x, z, width: w, depth: d }
  if (!plan.rooms.some((r) => inside([x, z], r, w / 2 + 0.04, d / 2 + 0.04)) || y + h > plan.height)
    return null
  if (
    plan.objects.some(
      (o) =>
        o.id !== support &&
        overlap(footprint(o), b) &&
        (o.base ?? 0) + o.size[1] > y &&
        (o.base ?? 0) < y + h,
    )
  )
    return null
  if (
    props.some((q) => {
      if (q.broken || q === held) return false
      const shape = propBox(q)
      return overlap(shape, b) && q.y + shape.height / 2 > y + 0.001 && q.y - shape.height / 2 < y + h - 0.001
    })
  )
    return null
  return { x, y: y + h / 2, z }
}
export function components(o: Furniture | Prop) {
  if ('kind' in o)
    return [
      'Grabbable',
      'Inspectable',
      'Throwable',
      ...Object.keys(o.components ?? {}).filter((key) => o.components?.[key]),
    ]
  const kind = stationKind(o)
  if (kind) return kind === 'fridge' ? ['Openable', 'Storage', 'Powered'] : ['Powered', 'Switchable']
  if (o.type === 'stairs' || o.climbable) return ['Climbable']
  return {
    sofa: ['Sittable'],
    table: ['Surface'],
    lamp: ['Switchable'],
    cabinet: ['Openable', 'Container', 'Surface'],
    shelf: ['Container'],
    box: ['Surface'],
    stairs: ['Climbable'],
  }[o.type]
}
