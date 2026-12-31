import type { Plan, Room, XZ } from './types.js'
import { validate } from './validate.js'
import { furnish, roomPresets } from './furnish.js'

const styles = {
  'warm-minimalism': ['#e6d9c6', '#a47751'],
  nordic: ['#ecece5', '#c1a47d'],
  graphite: ['#87847c', '#765c4a'],
}
export interface Brief {
  id?: string
  rooms: ('kitchen' | 'bedroom' | 'office' | 'living' | 'bath')[]
  area: number
  height?: number
  style?: keyof typeof styles
  seed?: number
}

/** A concept only. Never round a measured plan to this generator's grid. */
export function compose(brief: Brief) {
  const { area, rooms: roles, seed = 1, height = 2.85, style = 'warm-minimalism' } = brief
  if (
    !Array.isArray(roles) ||
    !roles.length ||
    roles.length > 10 ||
    roles.some((role) => !roomPresets.includes(role))
  )
    throw Error('Use 1–10 rooms from ' + roomPresets.join(', '))
  if (!Number.isFinite(area) || area < roles.length * 10 || area > roles.length * 60)
    throw Error('Use 10–60 m² average per room')
  if (
    !Object.hasOwn(styles, style) ||
    !Number.isSafeInteger(seed) ||
    !Number.isFinite(height) ||
    height < 2.35 ||
    height > 5
  )
    throw Error('Invalid style, seed or ceiling height')
  const [wall, floor] = styles[style],
    n = roles.length
  const round = (n: number) => Math.round(n * 1000) / 1000
  const perimeter = n > 3 ? 2 : 1,
    depth = round(Math.sqrt(area / n)),
    width = round(area / depth / perimeter)
  const plan: Plan = {
    version: 1,
    units: 'm',
    height,
    style: 'residence',
    seed,
    clutter: 0.55,
    rooms: [],
    objects: [],
    props: [],
    doors: [],
    windows: [],
    spawn: { at: [0, 0], yaw: 0, pitch: -9 },
  }
  if (brief.id) plan.id = brief.id
  const warnings: { room: string; skipped: string[] }[] = []
  function open(a: Room, b: Room, at: XZ) {
    plan.doors.push({ id: 'door-' + plan.doors.length, at, width: 1.04, between: [a.id, b.id], open: true })
  }
  for (let row = 0; row < perimeter; row++) {
    const count = row === 0 ? Math.ceil(n / perimeter) : Math.floor(n / 2)
    const size = width / count
    for (let col = 0; col < count; col++) {
      const r = roles[plan.rooms.length],
        id = r + '-' + (plan.rooms.length + 1),
        x = round(col * size)
      const room: Room = {
        id,
        at: [x, row * depth],
        size: [round((col + 1) * size) - x, depth],
        wall,
        floor,
        floorType: r === 'bath' ? 'tile' : 'wood',
      }
      if (col) open(plan.rooms.at(-1)!, room, [x, round((row + 0.5) * depth)])
      else if (row) open(plan.rooms[0], room, [round(Math.min(plan.rooms[0].size[0], size) / 2), depth])
      plan.rooms.push(room)
      plan.windows!.push({
        id: 'window-' + id,
        room: id,
        side: row ? 'south' : 'north',
        offset: round(size / 2),
        width: round(Math.min(size * 0.68, 3.8)),
        sill: r === 'bath' ? 1.25 : 0.32,
        height: round(height - (r === 'bath' ? 1.58 : 0.58)),
      })
    }
  }
  const first = plan.rooms[0]
  plan.spawn.at = [round(first.size[0] / 2), round(depth * 0.72)]
  let next = plan
  const issues = validate(next)
  if (issues.length) throw Error(issues[0].message)
  for (const [i, room] of plan.rooms.entries()) {
    try {
      const result = furnish(next, room.id, roles[i])
      next = result.plan
      if (result.skipped.length) warnings.push({ room: room.id, skipped: result.skipped })
    } catch (e) {
      if (!(e instanceof Error) || !e.message.startsWith('Для этой группы')) throw e
      warnings.push({ room: room.id, skipped: [roles[i]] })
    }
  }
  return { plan: next, estimated: true, area: round(width * depth * perimeter), warnings }
}
