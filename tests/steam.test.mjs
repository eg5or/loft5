import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { compile } from '../dist/world.js'
import { buildScene, release } from '../dist/scene.js'
import { devices } from '../dist/devices.js'

function setup(t) {
  const w = compile({
    id: 'coffee',
    version: 1, units: 'm', height: 2.8,
    rooms: [{ id: 'room', at: [0, 0], size: [4, 4] }],
    doors: [], objects: [], spawn: { at: [2, 3], yaw: 0 },
    props: ['coffee', 'tea', 'water', 'juice', 'bottle'].map((id, i) => ({
      id, kind: id === 'bottle' ? 'bottle' : 'mug',
      size: [0.128, 0.1, 0.098], at: [1.6 + i * 0.2, 2],
      components: { LiquidContainer: { liquid: id === 'bottle' ? 'coffee' : id, sealed: false } },
    })),
  })
  const { scene, props } = buildScene(w)
  const mod = devices(scene, w, props, () => {})
  const camera = new PerspectiveCamera(65, 1, 0.01, 12)
  camera.position.set(2, 0.38, 3)
  camera.lookAt(2, 0.09, 2)
  const steam = scene.getObjectByName('loft5/steam')
  const tick = (volume = true, dt = 1 / 60) => mod.step(dt, camera, true, volume)
  const state = (key) => w.devices.things.get(key)
  t.after(() => {
    mod.dispose()
    assert.equal(steam.parent, null)
    release(scene)
  })
  return { w, props, steam, camera, tick, state }
}

test('hot mugs share one plume batch and follow the moving liquid, including after a sip', (t) => {
  const { w, props, steam, tick, state } = setup(t)
  tick()
  const geo = steam.geometry
  const { source, heat } = geo.attributes
  assert.ok(steam.visible && geo.isInstancedBufferGeometry)
  assert.equal(geo.instanceCount, 2)
  assert.equal(steam.material.depthWrite, false)
  const fixed = [source.version, heat.version]
  tick()
  assert.deepEqual([source.version, heat.version], fixed)
  const start = source.getY(0)
  const mug = props.get('coffee')
  assert.ok(Math.abs(source.getX(0) - (mug.position.x - 0.128 * 0.14)) < 1e-6)
  state('coffee').amount = 85
  tick()
  assert.ok(source.getY(0) < start && heat.getX(0) < heat.getX(1))
  assert.ok(w.take('coffee'))
  mug.rotation.z = 0.4
  tick(true, 0)
  const p = mug.worldToLocal(new Vector3().fromBufferAttribute(source, 0))
  assert.ok(Math.abs(p.x + 0.128 * 0.14) < 1e-6 && Math.abs(p.z) < 1e-6)
  mug.rotation.z = 1.4
  tick(true, 0)
  assert.equal(geo.instanceCount, 1)
  state('tea').broken = true
  tick()
  assert.equal(steam.visible, false)
})

test('steam respects volume, reduced motion, range, empty vessels, cooling and a fresh refill', (t) => {
  const motion = { matches: false }
  const old = globalThis.matchMedia
  globalThis.matchMedia = () => motion
  t.after(() => {
    if (old) globalThis.matchMedia = old
    else delete globalThis.matchMedia
  })
  const { camera, tick, steam, state } = setup(t)
  tick()
  const clock = steam.material.uniforms.clock
  const initial = clock.value
  tick(false)
  assert.equal(steam.visible, false)
  motion.matches = true
  tick()
  assert.equal(steam.visible, false)
  motion.matches = false
  camera.position.z = 8
  tick()
  assert.equal(steam.visible, false)
  assert.equal(clock.value, initial)
  camera.position.z = 3
  state('tea').amount = 0
  tick()
  assert.equal(steam.geometry.instanceCount, 1)
  for (let i = 0; i < 1801; i++) tick(true, 0.1)
  assert.equal(steam.visible, false)
  const cup = state('coffee')
  cup.amount = cup.capacity
  tick()
  assert.equal(steam.visible, true)
  cup.water = true
  tick()
  assert.equal(steam.visible, false)
})
