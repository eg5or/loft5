import { Raycaster, Vector3 } from 'three'
import { createPhysics } from '../dist/physics.js'
import { compile } from '../dist/index.js'
import { blocked, inside } from '../dist/layout.js'
import { drawersAt, offset, onTop } from '../dist/furniture.js'
import { buildScene, pick, release } from '../dist/scene.js'

// The grid only proposes routes. The player still has to walk every edge,
// hit the frontmost mesh through the normal picker and operate the real item.
const step = 0.1
const limit = 75000
const round = (n) => Math.round(n * 1e5) / 1e5
const at = (p) => [round(p.x), round(p.z)]
const distance = (node, x, z) => Math.hypot(node.x - x, node.z - z)

function reachable(world) {
  const { x, z } = world.position
  const cells = [{ x, z, i: 0, j: 0 }]
  const seen = new Set([0])
  for (let n = 0; n < cells.length && cells.length < limit; n++) {
    const prev = cells[n]
    for (const [i, j] of [
      [prev.i + 1, prev.j],
      [prev.i - 1, prev.j],
      [prev.i, prev.j + 1],
      [prev.i, prev.j - 1],
    ]) {
      const key = i * 2 * limit + j
      if (seen.has(key)) continue
      const u = x + i * step,
        v = z + j * step
      const height = world.floorAt(prev.x, prev.z)
      if (!world.canWalk(u, v, height) || !world.canWalk((u + prev.x) / 2, (v + prev.z) / 2, height)) continue
      if (Math.abs(world.floorAt(u, v) - height) > 0.205) continue
      seen.add(key)
      cells.push({ x: u, z: v, i, j, prev })
    }
  }
  return cells
}

// Non-interactive objects also need a clear line of sight. They have a
// named scene group but deliberately return null from the interaction picker.
function visibleId(scene, ray) {
  for (const hit of ray.intersectObjects(scene.children, true)) {
    let id,
      skip = false
    for (let node = hit.object; node; node = node.parent) {
      if (!node.visible || node.userData.pickThrough) skip = true
      id = node.userData.loftId || node.name || id
    }
    if (!skip) return id
  }
}

function aimPoints(item) {
  const [x, z] = item.at
  if (item.between) {
    const points = item.open ? [] : [[x, 1.15, z]]
    for (const side of [-1, 1]) {
      const edge = (item.width / 2 + 0.032) * side
      points.push(item.alongX ? [x + edge, 1.1, z] : [x, 1.1, z + edge])
    }
    return points
  }
  const [w, h, d] = item.size
  const y = item.y ?? 0
  const top = item.type === 'lamp' ? 0.82 : item.type === 'table' ? 0.98 : 0.5
  const turn = item.yaw === 90 || item.yaw === 270
  const points = [[x, y + h * top, z]]
  for (const side of [-0.38, 0.38]) {
    points.push([x + side * (turn ? d : w), y + h * top, z], [x, y + h * top, z + side * (turn ? w : d)])
  }
  return points
}

function approach(world, scene, cells, item) {
  const aims = aimPoints(item)
  const ray = new Raycaster(undefined, undefined, 0, 2.7)
  const [x, z] = item.at
  const maxRange = 2.7 + (item.width ?? Math.max(item.size[0], item.size[2])) / 2
  const seat = item.type === 'sofa' && offset(item, item.size[2] * 0.16)
  const room = item.kind && world.plan.rooms.find((r) => inside(item.at, r))
  const drawer = item.type === 'cabinet' && drawersAt(item, 1)
  for (const cell of cells) {
    if (item.kind && (distance(cell, x, z) > 1.65 || !inside([cell.x, cell.z], room))) continue
    if (seat && distance(cell, ...seat) > 2.7) continue
    if (drawer && blocked(cell.x, cell.z, drawer)) continue
    if (distance(cell, x, z) > maxRange) continue
    if (item.between && blocked(cell.x, cell.z, item.closed)) continue
    ray.ray.origin.set(cell.x, 1.59 + world.floorAt(cell.x, cell.z), cell.z)
    for (const point of aims) {
      const dir = new Vector3(...point).sub(ray.ray.origin)
      if (Math.abs(dir.normalize().y) > Math.sin((85 * Math.PI) / 180)) continue
      ray.ray.direction.copy(dir)
      if (visibleId(scene, ray) === item.id) return { cell, ray }
    }
  }
}

// Aim into the room from the reachable corner that frames the most items.
// Only these camera poses require full standing clearance, even in narrow halls.
function viewpoint(world, scene, room, cells) {
  const [x, z] = room.at,
    [w, d] = room.size
  const free = cells.filter((p) => inside([p.x, p.z], room, 0.25, 0.25) && world.clear(p.x, p.z))
  if (!free.length) return
  const items = [...world.plan.objects, ...world.props].filter((o) => inside(o.at, room))
  let best,
    highest = -Infinity
  for (const [u, v] of [
    [0.16, 0.84],
    [0.84, 0.84],
    [0.16, 0.16],
    [0.84, 0.16],
  ]) {
    const corner = free.reduce((a, b) =>
      distance(a, x + w * u, z + d * v) < distance(b, x + w * u, z + d * v) ? a : b,
    )
    const dx = x + w / 2 - corner.x,
      dz = z + d / 2 - corner.z
    const length = Math.hypot(dx, dz)
    let score = length / (w + d)
    for (const {
      at: [i, j],
    } of items) {
      const along = (i - corner.x) * dx + (j - corner.z) * dz
      if (along > Math.max(1, distance(corner, i, j) * 0.74) * length) score++
    }
    // A close lamp shade or shelf can hide most of an otherwise good view.
    // Probe the near metre across the centre of the frame before selecting it.
    const ray = new Raycaster(undefined, undefined, 0, 1)
    ray.ray.origin.set(corner.x, 1.59 + world.floorAt(corner.x, corner.z), corner.z)
    for (const side of [-0.6, 0, 0.6]) {
      ray.ray.direction.set(dx - side * dz, -0.17 * length, dz + side * dx).normalize()
      if (visibleId(scene, ray)) score -= (items.length + 1) / 2
    }
    if (score > highest) {
      highest = score
      best = corner
    }
  }
  return best
}

function compare(report, baseline) {
  const previous = baseline.walk ?? baseline
  if (!Array.isArray(previous.issues) || !Array.isArray(previous.inventory))
    throw Error('Expected a prior walk or diagnose report as baseline')
  const absent = (a, b) => a.filter((v) => !b.some((w) => w.id === v.id && w.code === v.code))
  const removed = absent(previous.inventory, report.inventory).map(({ id }) => ({ id, code: 'missing-id' }))
  const moved = []
  for (const { id, at } of report.inventory) {
    const before = previous.inventory.find((v) => v.id === id)
    if (!at || !before?.at) continue
    const delta = at.map((v, i) => round(v - before.at[i]))
    if (delta.some((n) => n)) moved.push({ id, delta })
  }
  const regressions = [...absent(report.issues, previous.issues), ...removed]
  return { regressions, resolved: absent(previous.issues, report.issues), moved }
}

export async function walk(plan, baseline) {
  const world = compile(plan)
  const physics = world.props.length ? await createPhysics(world) : null
  const { scene, sync } = buildScene(world)
  const { position } = world
  const inventory = [
    ...plan.rooms,
    ...plan.doors,
    ...plan.objects,
    ...(plan.props ?? []),
    ...(plan.windows ?? []),
  ].map((item) => {
    if (item.side) {
      const room = plan.rooms.find((r) => r.id === item.room)
      const x = item.side === 'west' ? 0 : item.side === 'east' ? room.size[0] : item.offset
      const z = item.side === 'north' ? 0 : item.side === 'south' ? room.size[1] : item.offset
      return { id: item.id, at: [room.at[0] + x, room.at[1] + z, item.sill] }
    }
    return { id: item.id, at: item.kind ? [...item.at, item.y ?? 0] : item.at }
  })
  const report = {
    grid: step,
    steps: 0,
    inventory,
    rooms: [],
    accessible: [],
    interactions: [],
    displacements: [],
    issues: [],
  }
  const issue = (id, code, details) => report.issues.push({ id, code, ...details })
  function update(frames) {
    for (let frame = 0; frame < frames; frame++) {
      world.update(1 / 60)
      physics?.step(1 / 60)
    }
    sync()
    scene.updateMatrixWorld(true)
  }
  function follow(id, cell) {
    const path = []
    for (let n = cell; n.prev; n = n.prev) path.push(n)
    for (const point of path.reverse()) {
      world.move(point.x - position.x, point.z - position.z)
      world.update(1 / 60)
      world.integrate(1 / 60)
      report.steps++
      if (distance(position, point.x, point.z) > 1e-5) {
        issue(id, 'movement-blocked', { at: at(position), expected: at(point) })
        return false
      }
    }
    update(0)
    return true
  }
  function tryItem(item, cells) {
    const { id } = item
    if (item.type === 'stairs') {
      const highest = cells.find(
        (p) => onTop(item, p.x, p.z) && world.floorAt(p.x, p.z) >= item.size[1] - 1e-5,
      )
      if (!highest) return false
      if (follow(id, highest)) {
        if (Math.abs(world.player.y - item.size[1]) > 1e-5) issue(id, 'failed-climb')
        else {
          report.accessible.push(id)
          report.interactions.push({ id, action: 'climb' })
        }
      }
      return true
    }
    const option = approach(world, scene, cells, item)
    if (!option) return false
    if (!follow(id, option.cell)) return true
    if (visibleId(scene, option.ray) !== id) {
      issue(id, 'occluded')
      return true
    }
    report.accessible.push(id)
    if (!item.between && !item.kind && !world.devices.stations.has(id) && !['lamp', 'sofa', 'cabinet'].includes(item.type)) return true
    const target = pick(world, scene, option.ray)
    if (target?.id !== id) {
      issue(id, 'pick-failed', { at: at(position) })
      return true
    }
    function act(action, apply) {
      if (!apply()) {
        issue(id, 'interaction-failed', { action, at: at(position) })
        return false
      }
      report.interactions.push({ id, action })
      update(40)
      return true
    }
    if (target.action === 'take') {
      const support = plan.objects.find((o) => onTop(o, ...item.at) && Math.abs(o.size[1] - item.y) < 0.001)
      if (!act('take', () => world.take(id)) || !act('place', () => world.place(...item.at, support?.id)))
        return true
      // Release a short distance above the same support, using real contacts
      // and the fixed physics timestep. A small roll is expected.
      const body = world.props.find((p) => p.id === id)
      const origin = { x: body.x, y: body.y + 0.025, z: body.z }
      if (act('drop', () => world.take(id) && physics.launch(origin, { x: 0, y: -1, z: 0 }, 0))) {
        for (let i = 0; i < 10 && body.moving; i++) update(30)
        if (body.moving) issue(id, 'physics-unsettled')
      }
    } else if (act(target.action, () => world.toggle(id))) {
      if (target.action === 'sit') act('stand', () => world.stand())
      else if (!item.between || target.action === 'close') {
        const next = world.target(id)
        if (!next || next.action === target.action) issue(id, 'unchanged-state')
        else act(next.action, () => world.toggle(id))
      }
      if (item.between && item.progress < 0.999) issue(id, 'door-blocked')
    }
    return true
  }
  try {
    update(60)
    // An earlier entry may be behind a later closed door. Retry after opening it.
    const pending = new Set(world.doors)
    while (pending.size) {
      let progress = false
      const cells = reachable(world)
      for (const item of pending) {
        if (!tryItem(item, cells)) continue
        pending.delete(item)
        progress = true
        break
      }
      if (!progress) {
        for (const { id } of pending) issue(id, cells.length >= limit ? 'grid-limit' : 'unreachable-door')
        break
      }
    }
    for (const room of plan.rooms) {
      const [x, z] = room.at,
        [w, d] = room.size
      const cells = reachable(world)
      const goal = viewpoint(world, scene, room, cells)
      if (!goal) issue(room.id, cells.length >= limit ? 'grid-limit' : 'unreachable-room')
      else if (follow(room.id, goal)) {
        const yaw = (Math.atan2(x + w / 2 - position.x, position.z - z - d / 2) * 180) / Math.PI
        report.rooms.push({ id: room.id, at: at(position), yaw: round(yaw), pitch: -10 })
      }
    }
    for (const item of [...plan.objects, ...(plan.props ?? [])]) {
      const cells = reachable(world)
      if (!tryItem(item, cells)) issue(item.id, cells.length >= limit ? 'grid-limit' : 'unreachable-item')
    }
    const [x, z] = plan.spawn.at
    const cells = reachable(world)
    const home = cells.find((p) => distance(p, x, z) <= step)
    if (!home || !follow('spawn', { x, z, prev: home })) issue('spawn', 'return-failed', { at: at(position) })
    update(60)
    for (const item of plan.props ?? []) {
      const body = world.props.find((v) => v.id === item.id)
      if (!body) {
        issue(item.id, 'missing-body')
        continue
      }
      const delta = [body.x - item.at[0], body.z - item.at[1], body.y - (item.y ?? 0) - item.size[1] / 2].map(
        round,
      )
      if (delta.some((v) => Math.abs(v) > 0.001)) report.displacements.push({ id: item.id, delta })
      if (delta.some((v) => !Number.isFinite(v) || Math.abs(v) > 0.03))
        issue(item.id, 'physics-drift', { delta })
    }
    if (baseline) report.comparison = compare(report, baseline)
    return { ok: !report.issues.length && !report.comparison?.regressions.length, ...report }
  } finally {
    physics?.dispose()
    release(scene)
  }
}
