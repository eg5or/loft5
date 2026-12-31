import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compile } from '../dist/world.js'
import { devices } from '../dist/devices.js'
import { printJob } from '../dist/devicesExtensions.js'
import { buildScene, release } from '../dist/scene.js'

function printer(t) {
  const w = compile({
    version: 1,
    height: 2.9,
    units: 'm',
    rooms: [{ id: 'room', at: [0, 0], size: [4, 4] }],
    doors: [],
    spawn: { at: [2, 2], yaw: 0 },
    objects: [
      { id: 'press', type: 'box', asset: 'appliance.printer', at: [2, 0.5], size: [0.813, 1.194, 0.792] },
    ],
  })
  const { scene, props } = buildScene(w),
    camera = new T.PerspectiveCamera()
  const samples = []
  const systems = devices(scene, w, props, () => {}, [printJob('press', 2, (v) => samples.push(v))])
  const rig = scene.getObjectByName('loft5.printer')
  const node = (name) => rig.getObjectByName('printer.' + name)
  const tick = (n = 1) => {
    for (let i = 0; i < n; i++) systems.step(1 / 60, camera, true)
    scene.updateMatrixWorld(true)
  }
  tick()
  t.after(() => {
    systems.dispose()
    release(scene)
  })
  return {
    rig,
    node,
    tick,
    samples,
    toggle: () => w.toggle('press'),
    station: w.devices.stations.get('press'),
  }
}

test('Atelier nozzle follows the growing contour, pauses in place and parks after the last layer', (t) => {
  const { node, tick, toggle, samples, station } = printer(t)
  const part = node('part'),
    stream = part.geometry
  const head = node('head'),
    carriage = node('carriage'),
    gantry = node('gantry'),
    spool = node('spool')
  const pose = () => [
    head.position.x,
    gantry.position.y,
    carriage.position.z,
    spool.rotation.z,
    stream.drawRange.count,
  ]
  assert.equal(part.visible, false)
  assert.ok(toggle())
  tick(19)
  assert.ok(part.visible)
  const start = pose()
  tick(17)
  const middle = pose()
  for (let i = 0; i < 5; i++) assert.notEqual(start[i], middle[i])
  const index = stream.index.getX(stream.drawRange.count - 2)
  const tip = new T.Vector3().fromBufferAttribute(stream.attributes.position, index).add(part.position)
  assert.ok(tip.distanceTo(new T.Vector3(...middle.slice(0, 3))) < 0.02)
  assert.ok(toggle())
  tick()
  const paused = pose(),
    n = samples.length,
    version = node('feed').geometry.attributes.position.version
  tick(140)
  assert.deepEqual(pose(), paused)
  assert.equal(samples.length, n)
  assert.equal(node('feed').geometry.attributes.position.version, version)
  assert.ok(toggle())
  tick(180)
  assert.equal(station.active, false)
  assert.equal(samples.at(-1), 1)
  assert.equal(stream.drawRange.count, stream.index.count)
  assert.ok(gantry.position.y > part.position.y + stream.boundingBox.max.y)
  assert.ok(head.position.x > 0.2)
  const parked = pose()
  tick(100)
  assert.deepEqual(pose(), parked)
})

test('three repeatable models change shape and filament while sharing a bounded set of meshes and buffers', (t) => {
  const { rig, node, toggle, tick } = printer(t)
  const part = node('part'),
    roll = node('filament')
  const geometry = part.geometry,
    positions = geometry.attributes.position
  const names = [],
    paints = [],
    heights = []
  let meshes = 0,
    triangles = 0
  rig.traverse((m) => {
    if (!m.isMesh) return
    meshes++
    triangles +=
      ((m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3) *
      (m.isInstancedMesh ? m.count : 1)
  })
  assert.ok(meshes <= 12, 'meshes ' + meshes)
  assert.ok(triangles < 30000, 'triangles ' + triangles)
  for (let i = 0; i < 4; i++) {
    assert.ok(toggle())
    tick(180)
    assert.equal(geometry, part.geometry)
    assert.equal(positions, part.geometry.attributes.position)
    assert.equal(part.material.color.getHex(), roll.material.color.getHex())
    assert.ok(positions.array.every(Number.isFinite))
    assert.ok(node('feed').geometry.attributes.normal.array.every(Number.isFinite))
    names.push(part.userData.design)
    paints.push(part.material.color.getHex())
    heights.push(geometry.boundingBox.max.y)
  }
  for (const values of [names, heights, paints]) {
    assert.equal(new Set(values).size, 3)
    assert.equal(values[0], values[3])
  }
})
