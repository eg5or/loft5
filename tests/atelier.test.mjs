import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compile, printJob, validate } from '../dist/index.js'
import { Vector3 } from 'three'
import { collectionStyle } from '../dist/collection-art.js'
import { buildScene, release } from '../dist/scene.js'
import { footprint, inside } from '../dist/layout.js'
import { passages } from '../dist/edit.js'

const atelier = () => JSON.parse(readFileSync(new URL('../examples/atelier.json', import.meta.url)))

test('Atelier is a separate three-room plan with free doorways and unobstructed drawers', () => {
  const plan = atelier()
  assert.deepEqual(validate(plan), [])
  assert.equal(passages(plan), '')
  assert.equal(plan.id, 'atelier-01')
  assert.equal(plan.rooms.length, 3)
  assert.ok(Math.abs(plan.rooms.reduce((n, r) => n + r.size[0] * r.size[1], 0) - 62.5223) < 1e-6)
  const world = compile(plan)
  for (const { at, open } of plan.doors) {
    assert.ok(open)
    assert.ok(world.clear(...at))
  }
  for (const [x, z, id] of [
    [5.4, 4.27, 'icebox'],
    [0.7, 4.59, 'serving'],
    [7.24, 2.24, 'galley'],
  ]) {
    world.position.x = x
    world.position.z = z
    assert.ok(world.clear(x, z), id)
    assert.ok(world.toggle(id), id)
    world.update(1)
    assert.ok(world.clear(x, z), id)
    assert.ok(world.toggle(id), id)
    world.update(1)
  }
})

test('the print job pauses at the switch and finishes once without running forever', () => {
  const world = compile(atelier())
  const press = world.devices.stations.get('press')
  assert.equal(press.kind, 'printer')
  const samples = []
  const job = printJob('press', 45, (p) => samples.push(p))({ world })
  assert.ok(world.toggle('press'))
  job.step(15)
  assert.equal(press.progress, 1 / 3)
  assert.ok(world.toggle('press'))
  job.step(90)
  assert.equal(press.progress, 1 / 3)
  assert.ok(world.toggle('press'))
  job.step(30)
  assert.equal(press.progress, 1)
  assert.equal(press.active, false)
  job.step(10)
  assert.deepEqual(samples, [1 / 3, 1])
})

test('the four-light study has its camera, screen, candle and text in the scene', () => {
  const world = compile(atelier())
  const lookup = (id) => world.props.find((p) => p.id === id)
  assert.equal(lookup('photo').kind, 'camera')
  assert.equal(lookup('votive').components.Flammable, true)
  assert.equal(world.devices.things.get('proofs').text.split('\n').length, 5)
  assert.equal(world.devices.stations.get('screen').kind, 'tv')
  assert.equal(world.devices.things.get('cup').amount, 0)
  assert.equal(world.devices.things.get('tea').amount, 202)
})

const residence = () => JSON.parse(readFileSync(new URL('../examples/residence.json', import.meta.url)))

test('the two interiors use separate, repeatable print and textile collections', () => {
  const motifs = [residence().seed, 0, atelier().seed]
  assert.deepEqual(motifs.map(collectionStyle), [0, 1, 2])
  assert.deepEqual(
    motifs.map((seed) => collectionStyle(seed + 3)),
    [0, 1, 2],
  )
  assert.equal(collectionStyle(), 0)
})

for (const plan of [atelier(), residence()]) {
  test(plan.id + ' keeps the bent canopy off the walls and adjacent furniture at maximum sway', (t) => {
    const { scene } = buildScene(compile(plan))
    t.after(() => release(scene))
    const sample = new Vector3()
    const plants = plan.objects.filter((o) => o.asset?.startsWith('plant.'))
    assert.ok(plants.length > 0)
    for (const plant of plants) {
      const room = plan.rooms.find((r) => inside(plant.at, r))
      const pivot = scene.getObjectByName(plant.id).children.find((c) => c.isGroup && c.position.y > 0.1)
      const mesh = pivot.children[0]
      const pos = mesh.geometry.attributes.position
      const obstacles = plan.objects
        .filter((o) => o.id !== plant.id)
        .map((o) => ({ ...footprint(o), height: o.size[1], id: o.id }))
        .filter(
          (o) =>
            Math.abs(o.x - plant.at[0]) < o.width / 2 + 2 && Math.abs(o.z - plant.at[1]) < o.depth / 2 + 2,
        )
      const sway = plant.size[1] > 1.3 ? 0.051 : 0.069
      for (const [x, z] of [
        [0, 0],
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        pivot.rotation.set(x * sway, 0, z * sway)
        mesh.updateWorldMatrix(true, false)
        for (let i = 0; i < pos.count; i++) {
          sample.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
          assert.ok(inside([sample.x, sample.z], room, 0.04, 0.04), plant.id)
          for (const block of obstacles) {
            if (
              sample.y < block.height &&
              Math.abs(sample.x - block.x) < block.width / 2 &&
              Math.abs(sample.z - block.z) < block.depth / 2
            )
              assert.fail(plant.id + ' crossed ' + block.id)
          }
        }
      }
    }
  })
}
