import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  closeSync,
  fstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, basename, join } from 'node:path'
import { compile, validate, furnish } from '../dist/index.js'
import { inside } from '../dist/layout.js'

const fields = {
  rooms: ['at', 'size', 'wall', 'floor', 'floorType'],
  doors: ['at', 'between', 'width', 'open'],
  objects: [
    'at',
    'size',
    'type',
    'yaw',
    'color',
    'on',
    'climbable',
    'asset',
    'material',
    'wear',
    'pillows',
    'blanket',
  ],
  props: ['at', 'size', 'kind', 'y', 'mass', 'color', 'friction', 'bounce', 'components', 'material'],
  windows: ['room', 'side', 'offset', 'width', 'sill', 'height'],
}
const entries = (plan) => Object.keys(fields).flatMap((key) => plan[key] ?? [])
export function issuesFor(plan) {
  return validate(plan).map((issue) => {
    const ids = new Set()
    for (const [, list, index] of (issue.path + ' ' + issue.message).matchAll(
      /(rooms|doors|objects|props|windows)\[(\d+)\]/g,
    )) {
      const id = plan?.[list]?.[index]?.id
      if (typeof id === 'string') ids.add(id)
    }
    return ids.size ? { ...issue, ids: [...ids] } : issue
  })
}

export function checked(plan) {
  const issues = issuesFor(plan)
  if (issues.length) throw Object.assign(Error('Invalid plan'), { issues })
  return plan
}

export { readPlan as importPlan } from '../dist/portable.js'

export function inspect(plan, id) {
  if (id === undefined) {
    const world = compile(plan)
    return {
      rooms: plan.rooms.map((r) => r.id),
      doors: plan.doors.length,
      objects: plan.objects.length,
      props: plan.props?.length ?? 0,
      windows: plan.windows?.length ?? 0,
      walls: world.walls.length,
      colliders: world.colliders.length,
    }
  }
  const list = Object.keys(fields).find((key) => plan[key]?.some((item) => item.id === id))
  if (!list) throw Error('Unknown id')
  const item = plan[list].find((item) => item.id === id)
  // A plan may carry private notes alongside its geometry. Only expose the
  // schema fields of the requested item. Edits still preserve all metadata.
  const room = Object.fromEntries(
    Object.entries(item).filter(([key]) => key === 'id' || fields[list].includes(key)),
  )
  if (list !== 'rooms') return room
  const inRoom = (list) => list.filter((o) => inside(o.at, room)).map((o) => o.id)
  return {
    room,
    doors: plan.doors.filter((o) => o.between.includes(id)).map((o) => o.id),
    objects: inRoom(plan.objects),
    props: inRoom(plan.props ?? []),
    windows: (plan.windows ?? []).filter((o) => o.room === id).map((o) => o.id),
  }
}

// Canonical colours let identical Three.js materials share a cache entry.
// Never change dimensions, metadata or order, even for coincident items.
export function optimize(plan) {
  const result = structuredClone(plan)
  for (const room of result.rooms) {
    if (room.wall) room.wall = room.wall.toLowerCase()
    if (room.floor) room.floor = room.floor.toLowerCase()
  }
  for (const door of result.doors) if (door.open === false) delete door.open
  for (const object of result.objects) if (object.yaw === 0) delete object.yaw
  for (const item of [...result.objects, ...(result.props ?? [])]) {
    if (item.color) item.color = item.color.toLowerCase()
  }
  return checked(result)
}

export function project(file) {
  const root = realpathSync(dirname(file))
  const path = join(root, basename(file))
  function read(validateInput = true) {
    // Refuse links and special files. No tool parameter is used as a path.
    if (realpathSync(root) !== root) throw Error('Project directory changed')
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const stat = fstatSync(fd)
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * 1024 ** 2)
        throw Error('Expected a single regular plan file up to 16 MiB')
      const data = readFileSync(fd)
      const revision = createHash('sha256').update(data).digest('hex')
      const plan = JSON.parse(data)
      return { plan: validateInput ? checked(plan) : plan, revision }
    } finally {
      closeSync(fd)
    }
  }
  function edit(id, patch, revision) {
    // Synchronous critical section serialises competing requests over stdio.
    const current = read(false)
    if (current.revision !== revision) throw Error('Stale revision. Inspect the scene again.')
    const { plan } = current
    const list = Object.keys(fields).find((key) => plan[key]?.some((item) => item.id === id))
    if (!list) throw Error('Unknown id')
    const keys = patch && typeof patch === 'object' && !Array.isArray(patch) ? Object.keys(patch) : []
    if (!keys.length || keys.some((key) => !fields[list].includes(key)))
      throw Error('Expected a non-empty patch using ' + fields[list].join(', '))
    const item = plan[list].find((item) => item.id === id)
    Object.assign(item, patch)
    return { ok: true, id, revision: save(plan, revision) }
  }
  function arrange(room, role, revision) {
    const current = read()
    if (revision !== undefined && current.revision !== revision)
      throw Error('Stale revision. Inspect the scene again.')
    const { plan, objects, props, skipped } = furnish(current.plan, room, role)
    const added = new Set([...objects, ...props])
    // Return only this proposal, not project metadata or previously placed items.
    const items = [...plan.objects, ...(plan.props ?? [])]
      .filter((o) => added.has(o.id))
      .map((o) => ({
        id: o.id,
        model: o.asset ?? o.kind,
        at: o.at,
        ...(o.kind ? { y: o.y } : { yaw: o.yaw ?? 0 }),
      }))
    return {
      ok: true,
      items,
      skipped,
      applied: revision !== undefined,
      revision: revision === undefined ? current.revision : save(plan, revision),
    }
  }
  function save(plan, revision) {
    const data = JSON.stringify(checked(plan), null, 2) + '\n'
    if (Buffer.byteLength(data) > 16 * 1024 ** 2) throw Error('Edited plan exceeds 16 MiB')
    const temp = join(root, '.loft5-' + randomUUID())
    const fd = openSync(temp, 'wx', 0o600)
    try {
      try {
        writeFileSync(fd, data)
      } finally {
        closeSync(fd)
      }
      if (read(false).revision !== revision) throw Error('Scene changed during edit')
      renameSync(temp, path)
    } catch (error) {
      unlinkSync(temp)
      throw error
    }
    return createHash('sha256').update(data).digest('hex')
  }
  return { read, edit, arrange }
}
