import type { Ambience } from './portable.js'
import type { Plan, Furniture, XZ, Room } from './types.js'
import { footprint, inside, blocked } from './layout.js'
import { validate } from './validate.js'
import { compile } from './world.js'
const round = (v: number) => Math.round(v * 1000) / 1000
export function snap(room: Room, item: Furniture, at: XZ, step = 0.05): XZ {
  const { width, depth } = footprint(item)
  return at.map((v, i) => {
    if (!step) return round(v)
    const half = (i ? depth : width) / 2 + 0.05
    const lo = room.at[i] + half,
      hi = room.at[i] + room.size[i] - half
    return round(Math.abs(v - lo) < 0.12 ? lo : Math.abs(v - hi) < 0.12 ? hi : Math.round(v / step) * step)
  }) as XZ
}
export function editItem(plan: Plan, id: string, patch: Partial<Furniture>) {
  const o = plan.objects.find((row) => row.id === id)
  if (!o) throw Error('Выберите предмет')
  const {
    at: [x, z],
    size: [, h],
    yaw = 0,
  } = o
  const b = footprint(o)
  const cargo = (plan.props ?? []).filter(
    (p) =>
      Math.abs((p.y ?? 0) - h) < 0.001 &&
      Math.abs(p.at[0] - x) <= b.width / 2 &&
      Math.abs(p.at[1] - z) <= b.depth / 2,
  )
  const angle = (((patch.yaw ?? yaw) - yaw) * Math.PI) / 180
  Object.assign(o, patch, { id })
  for (const p of cargo) {
    const u = p.at[0] - x,
      v = p.at[1] - z
    p.at = [
      round(o.at[0] + u * Math.cos(angle) - v * Math.sin(angle)),
      round(o.at[1] + u * Math.sin(angle) + v * Math.cos(angle)),
    ]
    p.y = o.size[1]
  }
}
export function problem(p: Plan) {
  const err = validate(p)[0]
  if (!err) return ''
  const ids = Array.from(
    (err.path + ' ' + err.message).matchAll(/(objects|rooms|props|doors|windows)\[(\d+)\]/g),
    (m) => p[m[1] as 'objects']?.[+m[2]]?.id ?? m[0],
  )
  const desc = err.message.includes('Overlap')
    ? 'Пересечение'
    : err.message.includes('fit')
      ? 'Выход за границы комнаты'
      : err.message.includes('support')
        ? 'Нет опоры для предмета'
        : err.message
  return desc + ' · ' + (ids.join(' / ') || err.path)
}
// Short reachability check for interactive edits. Full inspection remains available in the CLI.
export function passages(p: Plan) {
  const w = compile(p)
  for (const d of w.doors) {
    d.open = true
    d.progress = 1
  }
  w.update(0)
  const step = 0.12,
    seen = new Set<number>(),
    q: XZ[] = [[0, 0]],
    left = new Set(p.rooms)
  const [x0, z0] = p.spawn.at
  const obstacles = w.colliders.filter((b) => b.width > 0 && b.depth > 0)
  for (let i = 0; i < q.length && left.size; i++) {
    if (i >= 75000) return 'Слишком большой план для быстрой проверки'
    const [u, v] = q[i],
      x = x0 + step * u,
      z = z0 + step * v
    for (const r of left) if (inside([x, z], r, 0.18, 0.18)) left.delete(r)
    for (const [a, b] of [
      [u - 1, v],
      [u + 1, v],
      [u, v - 1],
      [u, v + 1],
    ]) {
      const key = a * 200001 + b
      if (seen.has(key)) continue
      seen.add(key)
      const tx = x0 + step * a,
        tz = z0 + step * b
      if (p.rooms.some((r) => inside([tx, tz], r)) && !obstacles.some((box) => blocked(tx, tz, box, 0.16)))
        q.push([a, b])
    }
  }
  return left.size ? 'Проверьте проход в ' + [...left].map((r) => r.id).join(', ') : ''
}
export function projectHistory(initial: Plan, ambience: Ambience = { hour: 16, weather: 'clear' }) {
  const issue = problem(initial)
  if (issue) throw Error(issue)
  const records = [{ plan: structuredClone(initial), start: { ...ambience }, name: 'Открытие проекта' }]
  let at = 0
  function commit(name: string, change: (p: Plan) => void, start: Ambience = records[at].start) {
    const plan = structuredClone(records[at].plan)
    change(plan)
    const issue = problem(plan)
    if (issue) throw Error(issue)
    if (
      JSON.stringify(plan) === JSON.stringify(records[at].plan) &&
      start.hour === records[at].start.hour &&
      start.weather === records[at].start.weather
    )
      return
    records.splice(++at, records.length, { name, plan, start: { ...start } })
    if (records.length > 60) {
      records.shift()
      at--
    }
  }
  function go(to: number) {
    if (records[to]) at = to
  }
  return {
    commit,
    go,
    get start() {
      return { ...records[at].start }
    },
    get plan() {
      return records[at].plan
    },
    get names() {
      return records.map((x) => x.name)
    },
    get index() {
      return at
    },
  }
}
