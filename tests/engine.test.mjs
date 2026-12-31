import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Raycaster, Vector3 } from 'three'
import { compile, validate } from '../dist/index.js'
import { buildScene, pick, release } from '../dist/scene.js'
import { headMotion, renderScale, frameClock } from '../dist/motion.js'

function rooms() {
  return {
    version: 1,
    units: 'm',
    height: 2.7,
    spawn: { at: [2, 2], yaw: 0 },
    rooms: [
      { id: 'south', at: [0, 0], size: [6, 5] },
      { id: 'north', at: [1, -4], size: [6, 4] },
    ],
    doors: [
      { id: 'west', between: ['south', 'north'], at: [2, 0], width: 1.2 },
      { id: 'east', between: ['north', 'south'], at: [4, 0], width: 1.1 },
    ],
    objects: [],
  }
}

for (const file of ['apartment', 'studio'])
  test('compile ' + file + ' and clean up resources', () => {
    const plan = JSON.parse(readFileSync(new URL('../examples/' + file + '.json', import.meta.url)))
    assert.deepEqual(validate(plan), [])
    const world = compile(plan)
    const { scene } = buildScene(world)
    const meshes = new Set()
    scene.traverse((m) => {
      if (m.isMesh) meshes.add(m.geometry)
    })
    assert.ok(meshes.size > 4)
    assert(scene.children.some((node) => node.isInstancedMesh && node.count > 1))
    let released = 0
    for (const mesh of meshes) mesh.addEventListener('dispose', () => released++)
    release(scene)
    assert.equal(released, meshes.size)
    assert.equal(scene.children.length, 0)
  })

test('bad input returns usable paths before allocation', () => {
  assert.equal(validate(null)[0].path, '$')
  const plan = rooms()
  plan.rooms[0].size = [6, Infinity]
  plan.doors[0].between = ['same', 'same']
  plan.spawn.at[0] = NaN
  plan.objects = [null]
  assert.deepEqual(
    validate(plan).map((i) => i.path),
    ['spawn', 'rooms[0].size', 'doors[0].between', 'objects[0]'],
  )
  assert.throws(() => compile(plan), /doors\[0\].between/)
})

test('ids, shared walls and opening clearance are validated', () => {
  const p = rooms()
  p.doors[0].id = 'south'
  assert.equal(validate(p)[0].path, 'doors[0].id')
  p.doors[0].id = 'west'
  p.doors[1].at = [1.15, 0]
  assert.match(validate(p)[0].message, /shared edge/)
  p.doors[1].at = [2.5, 0]
  assert.match(validate(p)[0].message, /Overlapping/)
  p.rooms[1].at = [1, -3.9]
  assert.match(validate(p)[0].message, /Overlaps/)
})

test('duplicate interactions target their own door and move the collision leaf with it', () => {
  const p = rooms()
  const w = compile(p)
  assert.equal(w.toggle('missing'), false)
  assert.equal(w.toggle('east'), true)
  w.update(0.25)
  assert.equal(w.doors[1].bounds.width, 0.55)
  assert.equal(w.doors[0].bounds.width, 1.2)
  w.update(0.25)
  w.move(0, -5)
  assert.ok(w.position.z > 0)
  w.move(2, 0)
  w.move(0, -2)
  assert.ok(w.position.z < 0)
  assert.deepEqual(p.spawn.at, [2, 2])
  assert.equal(p.doors[1].open, undefined)
})

test('no tunnelling or closing on an occupant even when entering mid-animation', () => {
  const w = compile(rooms())
  w.move(0, -100)
  assert.ok(w.position.z > 0 && w.position.z < 0.35)
  w.toggle('west')
  w.update(1)
  w.toggle('west')
  w.update(0.05)
  w.move(0, -w.position.z)
  w.update(1)
  assert.equal(w.doors[0].progress, 1)
  assert.equal(w.target('west'), null)
  assert.equal(w.toggle('west'), false)
  w.move(0, -100)
  assert.ok(w.position.z > -4 && w.position.z < -3.6)
  assert.deepEqual(w.target('west'), { id: 'west', action: 'close' })
  assert.equal(w.toggle('west'), true)
})

test('perpendicular openings work with off-centre room origins', () => {
  const p = rooms()
  p.rooms[1].at = [6, -1]
  p.doors = [{ ...p.doors[0], at: [6, 2], open: true }]
  const w = compile(p)
  assert.equal(w.doors[0].alongX, false)
  w.move(5, 0)
  assert.ok(Math.abs(w.position.x - 7) < 1e-6)
  w.toggle('west')
  w.update(1)
  w.move(-5, 0)
  assert.ok(w.position.x > 6)
})

test('rotated furniture affects walking and the spawn check', () => {
  const p = rooms()
  p.objects.push({ id: 'seat', type: 'sofa', at: [3, 2], size: [2.2, 1, 1] })
  assert.equal(validate(p)[0].path, 'spawn.at')
  p.objects[0].yaw = 90
  const w = compile(p)
  w.move(3, 0)
  assert.ok(w.position.x > 2 && w.position.x < 2.3)
})

test('nearest visible surface wins even with two identical lights and a wall', () => {
  const p = rooms()
  for (const [id, x] of [
    ['left', 2],
    ['middle', 3],
  ])
    p.objects.push({ id, at: [x, -0.65], type: 'lamp', size: [0.5, 1.9, 0.5] })
  const w = compile(p)
  const { scene, sync } = buildScene(w)
  function aim(x) {
    scene.updateMatrixWorld()
    return pick(w, scene, new Raycaster(new Vector3(x, 1.5, 1), new Vector3(0, 0, -1), 0, 2.7))
  }
  assert.deepEqual(aim(2), { id: 'west', action: 'open' })
  w.toggle('west')
  w.update(1)
  sync()
  assert.deepEqual(aim(2), { id: 'left', action: 'on' })
  assert.equal(aim(3), null)
  w.toggle('left')
  sync()
  assert.deepEqual(aim(2), { id: 'left', action: 'off' })
  assert.equal(w.lamps.get('middle'), false)
  assert.deepEqual(aim(4), { id: 'east', action: 'open' })
  release(scene)
})

test('pixel and frame budgets cover portrait screens, hardware limits and active motion', () => {
  assert.equal(renderScale(1920, 1080, 2, false, 4096), 1)
  assert.equal(renderScale(720, 1280, 2, true, 4096), 1)
  assert.equal(renderScale(2048, 1024, 2, true, 1024), 0.5)
  const due = frameClock()
  assert.equal(due(0, false), true)
  assert.equal(due(16, false), false)
  assert.equal(due(17, true), true)
  const bob = headMotion()
  assert.ok(bob(0.016, 0.028, 0, false).height !== 0)
  assert.deepEqual(bob(0.016, 0.028, 0, true), { height: 0, roll: 0, pitch: 0 })
})
