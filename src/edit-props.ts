import { loose, onTop, placement } from './furniture.js'
import { blocked, footprint, inside, radius } from './layout.js'
import type { Furniture, Plan, Prop, Room, XZ } from './types.js'

type Preset = Omit<Prop, 'id' | 'at' | 'y'> & { name: string }

export const propSpecs: Preset[] = [
  {
    kind: 'mug',
    name: 'Кружка',
    size: [0.132, 0.103, 0.097],
    color: '#a34d25',
    components: { LiquidContainer: true, Breakable: true },
  },
  {
    kind: 'bottle',
    name: 'Бутылка',
    size: [0.081, 0.286, 0.081],
    color: '#6a805a',
    components: { LiquidContainer: true, Breakable: true },
  },
  {
    kind: 'camera',
    name: 'Фотоаппарат',
    size: [0.153, 0.107, 0.137],
    color: '#272d31',
    components: { Powered: true },
  },
  {
    kind: 'book',
    name: 'Книга',
    size: [0.158, 0.042, 0.23],
    color: '#37534f',
    components: { Readable: true },
  },
  {
    kind: 'box',
    name: 'Свеча',
    size: [0.085, 0.12, 0.085],
    color: '#f2deb9',
    components: { Flammable: true },
  },
  { kind: 'crate', name: 'Ящик', size: [0.273, 0.124, 0.18], color: '#a57841' },
]

const cm = (n: number) => Math.round(n * 100) / 100

// Several decorated models use a box for walking collisions but have no usable top.
function surface(o: Furniture) {
  return o.type === 'table' || o.type === 'cabinet' || (o.type === 'box' && !o.asset)
}

function probe(plan: Plan, prop: Prop) {
  const others = (plan.props ?? []).filter((p) => p.id !== prop.id).map(loose)
  const held = loose(prop)
  const [width, , depth] = prop.size
  return (x: number, z: number, support?: Furniture): Prop | undefined => {
    if (
      support?.asset === 'table.pedestal' &&
      Math.hypot(Math.abs(x - support.at[0]) + width / 2, Math.abs(z - support.at[1]) + depth / 2) >
        support.size[0] / 2
    )
      return
    if (!support) {
      const area = { x, z, width, depth }
      if (
        blocked(...plan.spawn.at, area, radius) ||
        plan.doors.some((d) => blocked(...d.at, area, d.width / 2))
      )
        return
    }
    if (!placement(plan, others, held, x, z, support?.id)) return
    // Save the exact base height (not the physics centre), even on millimetre-height tables.
    return { ...structuredClone(prop), at: [x, z], y: support?.size[1] ?? 0 }
  }
}

export function placeProp(plan: Plan, prop: Prop, at: XZ): Prop {
  const x = cm(at[0]),
    z = cm(at[1])
  const support = plan.objects.find((o) => surface(o) && onTop(o, x, z))
  const result = probe(plan, prop)(x, z, support)
  if (!result) throw Error('Выберите свободное место, где предмет целиком поместится на полу или столешнице')
  return result
}

// Bounded, centre first, with both edges included even on very narrow supports.
function samples(center: number, span: number) {
  // Round the edge samples inward, so a last free strip never snaps off the table.
  const lo = Math.ceil((center - span / 2) * 100 - 1e-6)
  const hi = Math.floor((center + span / 2) * 100 + 1e-6)
  if (hi < lo) return []
  const count = Math.max(1, Math.min(32, Math.ceil((hi - lo) / 8)))
  const values = new Set([cm(center)])
  for (let i = 0; i <= count; i++) values.add(Math.round(lo + (i / count) * (hi - lo)) / 100)
  return [...values].sort((a, b) => Math.abs(a - center) - Math.abs(b - center))
}

export function addProp(
  plan: Plan,
  kind: Prop['kind'],
  id: string,
  room: Room,
  preferredSupport?: string,
): Prop {
  const spec = propSpecs.find((s) => s.kind === kind)
  if (!spec) throw Error('Неизвестный вид предмета')
  if (
    !id.trim() ||
    [plan.rooms, plan.objects, plan.doors, plan.windows, plan.props].some((rows) =>
      rows?.some((o) => o.id === id),
    )
  )
    throw Error('Укажите свободное имя предмета')
  if ((plan.props?.length ?? 0) >= 512) throw Error('В проекте уже 512 переносных предметов')
  const { name, ...preset } = spec
  const tryPlace = probe(plan, { ...preset, id, at: room.at })
  const priority = (o: Furniture) => (o.id === preferredSupport ? 0 : o.type === 'table' ? 1 : 2)
  const supports = plan.objects
    .filter((o) => surface(o) && inside(o.at, room) && (o.id === preferredSupport || o.size[1] <= 1.65))
    .sort((a, b) => priority(a) - priority(b))
  const floor = {
    x: room.at[0] + room.size[0] / 2,
    z: room.at[1] + room.size[1] / 2,
    width: room.size[0] - 0.08,
    depth: room.size[1] - 0.08,
  }
  for (const support of [...supports, undefined]) {
    if (support && support.size[1] + spec.size[1] > plan.height) continue
    const b = support ? footprint(support) : floor
    const xs = samples(b.x, b.width - spec.size[0]),
      zs = samples(b.z, b.depth - spec.size[2])
    for (const z of zs)
      for (const x of xs) {
        const result = tryPlace(x, z, support)
        if (result) return result
      }
  }
  throw Error('Нет свободного места для предмета «' + name + '» в этой комнате')
}
