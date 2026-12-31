import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compile } from '../dist/world.js'
import { snapshot, restore, persistence } from '../dist/storage.js'
import { createPhysics } from '../dist/physics.js'

const plan = () => ({
  id: 'double',
  version: 1,
  height: 2.9,
  units: 'm',
  style: 'residence',
  rooms: [
    { id: 'room', at: [0, 0], size: [8, 5] },
    { id: 'study', at: [8, 0], size: [3, 5] },
  ],
  spawn: { at: [4, 3.8], yaw: 0 },
  doors: [{ id: 'entry', at: [8, 2], width: 1, between: ['room', 'study'], open: true }],
  objects: [
    { id: 'A', type: 'table', at: [1, 1], size: [1, 0.8, 1] },
    { id: 'B', type: 'table', at: [3, 1], size: [1, 0.8, 1] },
    { id: 'D', type: 'cabinet', at: [5, 0.44], size: [0.97, 0.94, 0.75] },
    { id: 'F', type: 'box', asset: 'appliance.fridge', at: [6.5, 0.44], size: [0.8, 1.98, 0.75] },
    { id: 'L', type: 'lamp', at: [7, 4.45], size: [0.45, 1.65, 0.45], on: false },
  ],
  props: [
    { id: 'cup', kind: 'mug', at: [1.15, 1], size: [0.13, 0.1, 0.094], y: 0.8 },
    { id: 'book', kind: 'book', at: [2.91, 1], size: [0.185, 0.044, 0.23], y: 0.8 },
    { id: 'crate', kind: 'crate', at: [1.4, 2.83], size: [0.44, 0.58, 0.31] },
    { id: 'box', kind: 'crate', at: [2.25, 2.83], size: [0.44, 0.58, 0.31] },
  ],
})
function session() {
  const map = new Map(),
    storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }
  let errors = 0
  function enter(data = plan()) {
    const w = compile(data)
    return { w, s: persistence(w, 'fixture', storage, () => errors++) }
  }
  return { map, enter, errors: () => errors }
}

test('replays a furniture swap atomically with table cargo and floor items', () => {
  const { enter, errors } = session()
  const { w, s } = enter()
  assert.ok(w.relocate('A', 1, 4))
  assert.ok(w.relocate('B', 1, 1))
  assert.ok(w.relocate('A', 3, 1))
  assert.ok(w.relocate('L', 6.6, 3.8))
  Object.assign(w.position, { x: 2, z: 3.47 })
  assert.ok(w.take('crate'))
  assert.ok(w.place(3, 3))
  assert.ok(w.take('box'))
  assert.ok(w.place(1.4, 2.83))
  assert.ok(w.take('crate'))
  assert.ok(w.place(2.25, 2.83))
  assert.ok(w.toggle('D'))
  assert.ok(w.toggle('entry'))
  assert.ok(w.toggle('L'))
  assert.ok(w.toggle('F'))
  s.save()
  const { w: copy } = enter()
  assert.deepEqual(copy.plan.objects, w.plan.objects)
  assert.deepEqual(copy.furniture, w.furniture)
  assert.deepEqual(
    copy.props.map((p) => [p.x, p.y, p.z]),
    w.props.map((p) => [p.x, p.y, p.z]),
  )
  assert.ok(copy.clear(7, 4.45))
  assert.ok(!copy.clear(6.6, 3.8))
  assert.equal(copy.drawers[0].progress, 1)
  assert.equal(copy.devices.stations.get('F').progress, 1)
  assert.ok(!copy.doors[0].open)
  assert.ok(copy.lamps.get('L'))
  assert.equal(errors(), 0)
})

test('replacing a prop or changing a fixture anchor discards only incompatible overrides', () => {
  const { enter } = session()
  const { w, s } = enter()
  assert.ok(w.relocate('A', 1.22, 3.81))
  assert.ok(w.relocate('B', 3.65, 2.1))
  assert.ok(w.toggle('F'))
  assert.ok(w.toggle('L'))
  w.devices.things.get('cup').amount = 10
  s.save()
  const newer = plan()
  newer.objects[0].at = [1.54, 1.34]
  newer.objects[1].color = '#bb5544'
  newer.objects[3].asset = 'appliance.tv'
  newer.props[0] = { id: 'cup', kind: 'bottle', at: [1.54, 1.34], size: [0.081, 0.28, 0.081], y: 0.8 }
  newer.objects.reverse()
  const { w: copy } = enter(newer)
  assert.deepEqual(copy.plan.objects.find((q) => q.id === 'A').at, [1.54, 1.34])
  assert.deepEqual(copy.plan.objects.find((q) => q.id === 'B').at, [3.65, 2.1])
  assert.equal(copy.devices.things.get('cup').amount, 595)
  assert.equal(copy.devices.stations.get('F').active, false)
  assert.ok(copy.lamps.get('L'))
})

test('doors, drawers, props and appliance restore cannot close through spawn or current occupant', () => {
  const raw = snapshot(compile(plan()))
  raw.doors.entry = false
  raw.drawers.D = true
  raw.devices.stations.F = true
  const changed = plan()
  changed.spawn.at = [8, 2]
  const w = compile(changed)
  Object.assign(w.position, { x: 5, z: 1.04 })
  raw.furniture[1].at = [5, 1.49]
  raw.props[3].position = [5, 0.29, 1.04]
  assert.ok(restore(w, raw))
  assert.ok(w.doors[0].open)
  assert.equal(w.drawers[0].progress, 0)
  assert.deepEqual(w.plan.objects[1].at, [3, 1])
  assert.equal(w.props[3].x, 2.25)
  assert.ok(w.clear(8, 2))
  assert.ok(w.clear(5, 1.04))
  const fresh = plan()
  fresh.spawn.at = [6.5, 1.04]
  const other = compile(fresh)
  assert.ok(restore(other, raw))
  assert.equal(other.devices.stations.get('F').progress, 0)
  assert.ok(other.clear(6.5, 1.04))
})

test('new furniture and tall floor objects keep blocked drawers and fridge doors closed', () => {
  const current = plan()
  const raw = snapshot(compile(current))
  raw.drawers.D = true
  raw.devices.stations.F = true
  raw.props[2].position = [5, 0.29, 1.1]
  raw.props[3].position = [6.5, 0.29, 1.11]
  const w = compile(current)
  assert.ok(restore(w, raw))
  assert.equal(w.props[2].x, 5)
  assert.equal(w.props[3].x, 6.5)
  assert.equal(w.drawers[0].progress, 0)
  assert.equal(w.devices.stations.get('F').progress, 0)
  const shifted = plan()
  shifted.objects.push({ id: 'stool', type: 'box', at: [5, 1.23], size: [0.41, 0.7, 0.39] })
  const q = compile(shifted)
  assert.ok(restore(q, raw))
  assert.equal(q.props[2].x, 1.4)
  assert.equal(q.drawers[0].progress, 0)
})

test('rejects unsupported, clipped and malformed poses while preserving a valid rotated neighbour', () => {
  const w = compile(plan()),
    raw = snapshot(w)
  raw.props[0].position = [2.22, 1.3, 1.26]
  raw.props[1].rotation = [1.7, 0, 0, 0]
  raw.props[1].position = [2, 0.022, 2]
  raw.props[2].position = [0.062, 0.29, 1.89]
  raw.props[3].position = [3.78, 0.155, 2.31]
  raw.props[3].rotation = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]
  assert.ok(restore(w, raw))
  assert.deepEqual(
    w.props.map((q) => q.x),
    [1.15, 2.91, 1.4, 3.78],
  )
  assert.deepEqual(w.props[3].rotation, [Math.SQRT1_2, 0, 0, Math.SQRT1_2])
})

test('active rigid bodies retain their last settled pose and do not block other writes', async (t) => {
  const { enter, map } = session()
  const { w, s } = enter()
  const physics = await createPhysics(w)
  t.after(() => physics.dispose())
  Object.assign(w.position, { x: 2.25, z: 3.82 })
  assert.ok(w.take('box'))
  assert.ok(w.place(2.6, 3.13))
  s.save()
  assert.ok(w.take('box'))
  assert.ok(physics.launch({ x: 2.6, y: 1.4, z: 3.13 }, { x: 0, y: -1, z: 0 }, 0.2))
  physics.step(0.035)
  assert.ok(w.props[3].moving)
  assert.ok(w.toggle('L'))
  s.save()
  const first = enter().w
  assert.ok(first.lamps.get('L'))
  assert.ok(Math.abs(first.props[3].y - 0.29) < 0.00001)
  assert.equal(first.props[3].x, 2.6)
  for (let i = 0; i < 180; i++) physics.step(1 / 60)
  assert.ok(!w.props[3].moving)
  s.save()
  const second = enter().w
  assert.ok(Math.abs(second.props[3].x - w.props[3].x) < 0.0001)
  assert.ok(Math.abs(second.props[3].z - w.props[3].z) < 0.0001)
  assert.ok(s.reset())
  w.toggle('L')
  w.toggle('entry')
  s.save(true)
  assert.equal(map.get('loft5:fixture:v2'), '{"version":2}')
  assert.equal(enter().w.props[3].x, 2.25)
})

test('legacy saves migrate with warnings on unsupported schemas and without mutating the old value', () => {
  const { enter, map, errors } = session()
  const key = 'loft5:fixture:v2'
  map.set(key, JSON.stringify({ version: 2, props: [{ id: 'cup', position: [1, 0.05, 2] }] }))
  assert.equal(enter().w.props[0].x, 1)
  for (const raw of ['{', '{"version":7}', '{"version":2,"layout":{"version":8}}']) {
    map.set(key, raw)
    const { w, s } = enter()
    w.toggle('L')
    s.save(true)
    assert.equal(map.get(key), raw)
  }
  assert.equal(errors(), 3)
})

test('Residence 01 restores activated fixtures and the changed object locations', () => {
  const residence = JSON.parse(readFileSync(new URL('../examples/residence.json', import.meta.url)))
  const { enter } = session()
  const { w, s } = enter(residence)
  const p = w.props.find((p) => p.id === 'stoneware')
  Object.assign(w.position, { x: p.x, z: p.z - 0.89 })
  assert.ok(w.take(p.id))
  assert.ok(w.place(p.x - 0.04, p.z - 0.14, 'island'))
  assert.ok(w.toggle('cold'))
  assert.ok(w.toggle('cinema'))
  assert.ok(w.toggle('console'))
  s.save()
  const copy = enter(residence).w
  assert.deepEqual(
    copy.props.map((p) => [p.x, p.z]),
    w.props.map((p) => [p.x, p.z]),
  )
  assert.ok(copy.devices.stations.get('cold').active)
  assert.ok(copy.devices.stations.get('cinema').active)
  assert.ok(copy.drawers.find((q) => q.id === 'console').open)
})

test('a new floor prop rolls back its conflicting table and cargo only, not a compatible neighbour', () => {
  const { enter } = session()
  const { w, s } = enter()
  assert.ok(w.relocate('A', 3.04, 3.83))
  assert.ok(w.relocate('B', 4.01, 2.54))
  assert.ok(w.toggle('L'))
  s.save()
  const changed = plan()
  changed.props.push({ id: 'extra', kind: 'box', size: [0.17, 0.32, 0.195], at: [3, 3.84] })
  const q = enter(changed).w
  assert.deepEqual(q.plan.objects[0].at, [1, 1])
  assert.equal(q.props[0].x, 1.15)
  assert.deepEqual(q.plan.objects[1].at, [4.01, 2.54])
  assert.ok(q.lamps.get('L'))
  assert.equal(q.props[4].x, 3)
})

test('incompatible schema, wrong scope and blocked writes preserve the last valid record', () => {
  const { map, enter, errors } = session()
  const raw = snapshot(compile(plan()))
  raw.layout.id = 'different-room'
  const key = 'loft5:fixture:v2',
    serialized = JSON.stringify(raw)
  map.set(key, serialized)
  const { w, s } = enter()
  w.toggle('L')
  s.save(true)
  assert.equal(map.get(key), serialized)
  assert.equal(errors(), 1)
  let count = 0
  const denied = persistence(
    compile(plan()),
    'new',
    {
      getItem: () => null,
      setItem: () => {
        throw Error('disabled')
      },
    },
    () => count++,
  )
  denied.save(true)
  denied.save(true)
  assert.equal(count, 1)
  assert.equal(denied.reset(), false)
})

test('the approach to an open door stays clear and overlapping saved items cannot occupy the same surface', () => {
  const w = compile(plan()),
    raw = snapshot(w)
  raw.furniture[4].at = [7.72, 2]
  raw.props[2].position = [3.5, 0.29, 2.49]
  raw.props[3].position = [3.53, 0.29, 2.5]
  assert.ok(restore(w, raw))
  assert.ok(w.clear(8, 2))
  assert.deepEqual(w.plan.objects[4].at, [7, 4.45])
  assert.equal(w.props[2].x, 1.4)
  assert.equal(w.props[3].x, 2.25)
})
