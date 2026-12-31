import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera, Box3 } from 'three'
import { compile, validate, catalog } from '../dist/index.js'
import { buildScene, release } from '../dist/scene.js'
import { seedFor } from '../dist/collection-mesh.js'

const home = () => JSON.parse(readFileSync(new URL('../examples/residence.json', import.meta.url)))
const setup = (t) => {
  const world = compile(home())
  const scene = buildScene(world)
  t.after(() => release(scene.scene))
  return { ...scene, world }
}

test('Residence 01 is a measured seven-zone interior with an independent save ID', () => {
  const plan = home()
  assert.deepEqual(validate(plan), [])
  assert.equal(plan.rooms.length, 7)
  assert.ok(Math.abs(plan.rooms.reduce((n, r) => n + r.size[0] * r.size[1], 0) - 97.3175) < 0.00001)
  assert.equal(plan.id, 'residence-01')
  assert.equal(seedFor('leaf', 19)(), seedFor('leaf', 19)())
})

test('all catalog assets work outside Residence without a DOM, with finite merged geometry', () => {
  assert.ok(catalog.length >= 38)
  assert.equal(catalog.length, new Set(catalog.map((s) => s.asset)).size)
  assert.equal(catalog.filter((s) => s.asset.startsWith('plant.')).length, 15)
  for (const { asset, type, size } of catalog) {
    const world = compile({
      version: 1,
      units: 'm',
      height: 3.1,
      spawn: { at: [4, 7], yaw: 0 },
      rooms: [{ id: 'room', at: [0, 0], size: [8, 8] }],
      doors: [],
      objects: [{ id: 'sample', type, size, asset, at: [4, 3], yaw: 90 }],
    })
    const { scene } = buildScene(world)
    try {
      const group = scene.getObjectByName('sample')
      const box = new Box3().setFromObject(group)
      assert.ok(Number.isFinite(box.min.x + box.max.x + box.min.y + box.max.y + box.min.z + box.max.z), asset)
      assert.ok(box.min.y > -0.025, asset)
      let draws = 0
      group.traverse((o) => {
        if (o.isMesh) {
          draws++
          assert.notEqual(
            o.userData.surface,
            'glass',
            'window shaders cannot be installed on appliance glass',
          )
        }
      })
      assert.ok(draws > 0 && draws <= 13, asset + ' uses ' + draws + ' draws')
    } finally {
      release(scene)
    }
  }
})

test('interactive fixtures preserve drawer anchors, change seat geometry and follow moved furniture', (t) => {
  const { world, scene, sync, animate } = setup(t)
  const cam = new PerspectiveCamera()
  assert.ok(world.toggle('console'))
  world.update(0.7)
  sync()
  const cabinet = scene.getObjectByName('console')
  assert.ok(cabinet.children.some((child) => child.isGroup && child.position.z > 0.28))
  world.position.x = 2.1
  world.position.z = 1.6
  const couch = scene.getObjectByName('linen')
  const vertices = couch.children.find((c) => c.material?.name === 'loft5/boucle').geometry.attributes
    .position
  const atRest = vertices.array.slice()
  assert.ok(world.sit('linen'))
  for (let i = 0; i < 30; i++) animate(1 / 30, cam)
  assert.ok(atRest.some((v, i) => v - vertices.array[i] > 0.014))
  assert.ok(world.stand())
  for (let i = 0; i < 55; i++) animate(1 / 30, cam)
  assert.deepEqual(vertices.array, atRest)
  assert.ok(world.relocate('coffee', 2.24, 2.41))
  sync()
  const table = scene.getObjectByName('coffee')
  assert.equal(table.position.x, 2.24)
  assert.equal(table.position.z, 2.41)
})

test('the crown reacts to a passing camera, then settles without moving the pot', (t) => {
  const { scene, animate } = setup(t)
  const tree = scene.getObjectByName('bird')
  const cam = new PerspectiveCamera()
  cam.position.set(0.9, 1.58, 1.4)
  animate(0.033, cam)
  cam.position.set(0.9, 1.58, 0.81)
  animate(0.033, cam)
  const crown = tree.children.find((c) => c.isGroup && c.position.y > 0.1)
  assert.ok(Math.abs(crown.rotation.z) > 0.002)
  assert.equal(tree.rotation.z, 0)
  cam.position.set(6, 1.58, 4)
  for (let i = 0; i < 135; i++) animate(1 / 30, cam)
  assert.ok(Math.abs(crown.rotation.z) < 0.001)
})
