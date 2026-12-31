import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compile, validate, portablePlan, readPlan } from '../dist/index.js'
import { arcPoints } from '../dist/architecture.js'
import { inside } from '../dist/layout.js'
import { buildScene, release } from '../dist/scene.js'
import { snapshot, restore } from '../dist/storage.js'
import { createPhysics } from '../dist/physics.js'

const demo = () => JSON.parse(readFileSync(new URL('../examples/architecture.json', import.meta.url)))
const shell = () => ({
  version: 1,
  height: 5.5,
  units: 'm',
  spawn: { at: [1, 3], yaw: 0 },
  doors: [],
  objects: [],
  rooms: [{ id: 'one', at: [0, 0], size: [8, 6] }],
})

test('Outlines clip footprints against a concave notch and allow either winding', () => {
  const p = shell(),
    room = p.rooms[0]
  room.outline = [
    [0, 0],
    [3, 0],
    [3, 2],
    [4, 2],
    [4, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ]
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(validate(p), [])
    const w = compile(p)
    assert.equal(inside([4.3, 1.3], room, 1.9, 0.38), false)
    assert.equal(inside([3.5, 2.1], room, 1, 0.1), true)
    assert.equal(w.clear(3.2, 1.5), false)
    w.move(2.5, 0)
    w.move(0, -2.5)
    assert.ok(w.position.z > 2.2 && w.position.z < 2.4)
    room.outline.reverse()
  }
})

test('Slanted wall uses the same normal for shell, spawn and movement', () => {
  const p = shell()
  p.rooms[0].outline = [
    [0, 0],
    [6, 0],
    [8, 2],
    [8, 6],
    [0, 6],
  ]
  const w = compile(p)
  assert.equal(w.clear(6.9, 1), false)
  assert.equal(w.clear(6.5, 1), true)
  w.move(4, -2)
  w.move(2, 0)
  assert.ok(w.position.x > 6.48 && w.position.x < 6.68)
  const { scene } = buildScene(w)
  assert.equal(
    scene.children.some((n) => n.userData.surface === 'floor' && n.geometry?.type === 'ShapeGeometry'),
    true,
  )
  release(scene)
  p.spawn.at = [6.9, 1]
  assert.ok(validate(p).some((i) => i.path === 'spawn.at'))
})

test('Door openings split an outlined room at the shared straight edge only', () => {
  const p = shell()
  p.rooms[0].outline = [
    [0, 0],
    [6, 0],
    [8, 2],
    [8, 6],
    [0, 6],
  ]
  p.rooms.push({ id: 'two', at: [8, 0], size: [3, 6] })
  p.doors.push({ id: 'through', between: ['one', 'two'], at: [8, 3], width: 1, open: true })
  const w = compile(p)
  w.move(8, 0)
  assert.ok(w.position.x > 8.9)
  p.doors[0].at = [8, 1]
  assert.match(validate(p)[0].message, /straight/)
})

test('Structure validation rejects invalid silhouettes, lift shafts and incomplete deck support', () => {
  for (const bad of [
    false,
    null,
    {},
    [],
    [
      [0, 0],
      [8, 6],
      [0, 6],
      [8, 0],
    ],
    [
      [1, 1],
      [7, 2],
      [1, 1],
    ],
    [
      [0, 0],
      [8, 0],
      [9, 1],
      [4, 4],
    ],
  ]) {
    const p = shell()
    p.rooms[0].outline = bad
    assert.ok(validate(p).some((i) => i.path.endsWith('.outline')))
  }
  for (const bad of [
    { columns: [null] },
    {
      partitions: [
        {
          points: [
            [0, 0],
            [0, 0],
          ],
        },
      ],
    },
    {
      partitions: [
        {
          points: [
            [0, 1],
            [8, 1],
          ],
          arch: { width: 8, shoulder: 2, rise: 1 },
        },
      ],
    },
    { lifts: [{ at: [4, 3], size: [1, 1], id: 'one', top: 3 }] },
    { decks: [{ at: [4, 1], size: [3, 2], top: 4.7 }] },
    { columns: [{ at: [4, 3], radius: 0.15 }], lifts: [{ at: [4, 3], size: [1, 1], id: 'lift', top: 3 }] },
  ]) {
    assert.ok(validate({ ...shell(), architecture: bad }).some((i) => i.path.startsWith('architecture')))
  }
  const p = demo()
  p.objects.find((o) => o.id === 'coral').at = [5, 5]
  assert.ok(validate(p).some((i) => i.path.endsWith('.base')))
})

test('Walk through an arch, avoid its jamb, curved rail and round column', () => {
  const p = shell()
  p.architecture = {
    columns: [{ at: [5, 4], radius: 0.2 }],
    partitions: [
      {
        points: [
          [3, 0.4],
          [3, 5.6],
        ],
        height: 3,
        arch: { width: 2, rise: 0.8, shoulder: 2 },
      },
      { points: arcPoints([6, 3], 1, 270, 450, 20), rail: true },
    ],
  }
  const w = compile(p)
  assert.equal(w.clear(3, 1), false)
  assert.equal(w.clear(5.28, 4.28), false)
  assert.equal(w.clear(5.32, 4.32), true)
  w.move(7, 0)
  assert.ok(w.position.x > 6.62 && w.position.x < 6.85)
  assert.throws(() => arcPoints([0, 0], 1, 0, 90, 9000), RangeError)
})

test('Stair, deck and lift form a round trip with a true underpass', () => {
  const w = compile(demo())
  w.move(2.2, 0)
  w.move(0, -6.8)
  assert.equal(w.player.y, 2.7)
  assert.ok(w.clear(4.5, 2))
  assert.equal(w.clear(6, 3.2), false)
  assert.equal(w.clear(4.5, 2, 0.217, 0), true)
  assert.equal(w.clear(7.56, 3.05, 0.217, 0), false)
  w.move(2, 0)
  assert.equal(w.ride('lift'), true)
  assert.equal(w.ride('lift'), false)
  w.update(4)
  w.move(0, 2)
  assert.equal(w.toggle('lift'), true)
  w.update(1)
  assert.ok(w.player.y > 0 && w.player.y < 2.7)
  assert.equal(w.jump(), false)
  const point = { ...w.position }
  w.move(1, -2)
  assert.deepEqual(w.position, point)
  w.update(3)
  assert.equal(w.player.y, 0)
  assert.equal(w.ride('lift'), true)
  w.update(3)
  assert.equal(w.player.y, 2.7)
  w.move(0, -2)
  w.move(-2, 0)
  w.move(0, 6.8)
  assert.equal(w.player.y, 0)
})

test('Raised surface supports seats and saved props without blocking the lower level', () => {
  const p = shell()
  p.architecture = { decks: [{ at: [5, 3], size: [4, 4], top: 2.7 }] }
  p.objects.push({ type: 'sofa', id: 's', at: [4, 2], size: [1, 0.8, 1], base: 2.7 })
  p.props = [{ id: 'book', kind: 'book', at: [4, 3], size: [0.2, 0.03, 0.2], y: 2.7 }]
  const w = compile(p)
  assert.equal(w.clear(4, 2), true)
  w.player.y = 2.7
  Object.assign(w.position, { x: 4, z: 3 })
  assert.equal(w.clear(4, 2), false)
  assert.equal(w.sit('s'), true)
  assert.equal(w.player.y, 2.7)
  assert.equal(w.stand(), true)
  assert.equal(w.take('book'), true)
  assert.equal(w.place(4.5, 3), true)
  const next = compile(p)
  assert.equal(restore(next, snapshot(w)), true)
  assert.equal(next.props[0].x, 4.5)
  assert.ok(Math.abs(next.props[0].y - 2.715) < 1e-6)
})

test('Rapier drop lands on a mezzanine instead of passing through to the room below', async () => {
  const p = shell()
  p.architecture = { decks: [{ at: [5, 3], size: [4, 4], top: 2.7 }] }
  p.props = [{ id: 'crate', kind: 'crate', at: [5, 3], size: [0.2, 0.2, 0.2], y: 2.7 }]
  const w = compile(p)
  w.player.y = 2.7
  Object.assign(w.position, { x: 4, z: 3 })
  assert.ok(w.take('crate'))
  const physics = await createPhysics(w)
  try {
    assert.ok(physics.launch({ x: 4.75, y: 3.74, z: 3 }, { x: 0, y: -1, z: 0 }, 0))
    for (let i = 0; i < 150; i++) physics.step(1 / 60)
    assert.ok(Math.abs(w.props[0].y - 2.8) < 0.03)
  } finally {
    physics.dispose()
  }
})

test('Metric import scales contours, panels and landings and cleans private lift ids', () => {
  const p = {
    ...shell(),
    units: 'cm',
    height: 550,
    spawn: { at: [100, 300], yaw: 0 },
    rooms: [
      {
        at: [0, 0],
        size: [800, 600],
        id: 'home',
        outline: [
          [0, 0],
          [800, 0],
          [800, 600],
          [0, 600],
        ],
      },
    ],
    architecture: {
      lifts: [{ id: 'owner-home', at: [700, 400], size: [100, 100], top: 290 }],
      partitions: [
        {
          points: [
            [400, 0],
            [400, 600],
          ],
          arch: { width: 200, shoulder: 200, rise: 50 },
          private: 'owner-home',
        },
      ],
    },
  }
  const view = portablePlan(readPlan(JSON.stringify(p)))
  assert.equal(view.rooms[0].outline[1][0], 8)
  assert.equal(view.architecture.lifts[0].top, 2.9)
  assert.equal(view.architecture.partitions[0].arch.rise, 0.5)
  assert.equal(JSON.stringify(view).includes('owner-home'), false)
})
