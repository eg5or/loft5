import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compile } from '../dist/world.js'
import { buildScene, pick, release } from '../dist/scene.js'
import { devices } from '../dist/devices.js'
import { components } from '../dist/furniture.js'
import { liquidSection } from '../dist/devicesFluid.js'
import { restore, snapshot, persistence } from '../dist/storage.js'
import { createPhysics } from '../dist/physics.js'

const base = () => ({
  id: 'appliances',
  version: 1,
  units: 'm',
  height: 2.86,
  style: 'residence',
  rooms: [{ id: 'room', at: [0, 0], size: [6, 5] }],
  doors: [],
  spawn: { at: [2, 3], yaw: 0 },
  objects: [
    { id: 'fridge', type: 'box', asset: 'appliance.fridge', size: [0.8, 1.9, 0.68], at: [1, 0.49] },
    { id: 'screen', type: 'box', asset: 'appliance.tv', size: [1.65, 1.36, 0.45], at: [3.8, 0.39] },
    { id: 'counter', type: 'table', at: [2, 2], size: [1.8, 0.8, 1] },
  ],
  props: [
    { id: 'cup', kind: 'mug', size: [0.132, 0.105, 0.094], at: [1.5, 2], y: 0.8 },
    { id: 'jar', kind: 'bottle', size: [0.08, 0.27, 0.08], at: [2, 2], y: 0.8 },
    { id: 'tearoom', kind: 'book', size: [0.179, 0.035, 0.21], at: [2.38, 2.1], y: 0.8 },
    { id: 'wick', kind: 'box', size: [0.082, 0.13, 0.082], at: [2.73, 2], y: 0.8 },
  ],
})
function setup(t, plan = base(), plugins = []) {
  const w = compile(plan)
  const { scene, props, sync } = buildScene(w)
  const mod = devices(scene, w, props, () => {}, plugins)
  const camera = new T.PerspectiveCamera()
  function tick(frames = 1) {
    for (let i = 0; i < frames; i++) {
      w.update(1 / 60)
      sync()
      mod.step(1 / 60, camera, true)
    }
    scene.updateMatrixWorld(true)
  }
  tick()
  t.after(() => {
    mod.dispose()
    release(scene)
  })
  return { w, scene, props, tick, mod, state: (id) => w.devices.things.get(id) }
}

test('refrigerator leaves respect sweep, interactions survive a second layout, optional displays follow state', (t) => {
  for (const yaw of [0, 270]) {
    const plan = base()
    if (yaw === 270) Object.assign(plan.objects[0], { yaw, at: [0.48, 3.8] })
    const { w, tick, scene } = setup(t, plan)
    const z = yaw === 0 ? 1.18 : 3.8,
      x = yaw === 0 ? 1 : 1.18
    Object.assign(w.position, { x, z })
    assert.equal(w.toggle('fridge'), false)
    Object.assign(w.position, { x: 1.75, z: 3.5 })
    assert.equal(w.toggle('fridge'), true)
    tick(48)
    assert.equal(w.target('fridge').action, 'close')
    assert.equal(w.clear(x, z), false)
    assert.equal(w.relocate('fridge', 5, 4), false)
    assert.ok(w.toggle('fridge'))
    tick(48)
    assert.equal(w.clear(x, z), true)
    const hit = pick(w, scene, new T.Raycaster(new T.Vector3(3.8, 1, 1.6), new T.Vector3(0, 0, -1), 0, 2.7))
    assert.equal(hit.id, 'screen')
    assert.ok(w.toggle('screen'))
    tick()
    assert.equal(w.target('screen').action, 'off')
    const saved = snapshot(w),
      next = compile(plan)
    assert.ok(restore(next, saved))
    assert.equal(next.devices.stations.get('screen').active, true)
  }
})
test('actual mug profile pours into counter patches with conserved volume, expiry and reload', (t) => {
  const { w, state, tick, props } = setup(t)
  const cup = state('cup')
  assert.equal(cup.amount, 240)
  assert.ok(w.take('cup'))
  const g = props.get('cup')
  g.position.set(1.46, 1.13, 2)
  g.rotation.z = 2.35
  tick(145)
  assert.equal(cup.amount, 0)
  const patches = w.devices.patches
  assert.ok(patches.length > 0 && patches.every((p) => Math.abs(p.y - 0.8) < 0.001))
  assert.ok(Math.abs(patches.reduce((n, p) => n + p.ml, 0) - 240) < 0.001)
  const copy = compile(base())
  restore(copy, snapshot(w))
  assert.equal(copy.devices.things.get('cup').amount, 0)
  assert.deepEqual(copy.devices.patches, patches)
  tick(60 * 85)
  assert.equal(w.devices.patches.length, 0)
})
test('cap prevents loss, a second rim catches the jet, excess falls on support', (t) => {
  const data = base()
  data.props[0].components = { LiquidContainer: { volumeML: 0, capacityML: 124 } }
  data.props[1].components = { LiquidContainer: { volumeML: 187 } }
  const { w, state, tick, props, mod } = setup(t, data)
  assert.ok(w.take('jar'))
  const g = props.get('jar')
  g.position.set(1.5 - 0.132 * 0.14, 1.21, 2)
  g.rotation.x = Math.PI
  tick(80)
  assert.equal(state('jar').amount, 187)
  assert.ok(mod.action())
  tick(240)
  assert.ok(Math.abs(state('cup').amount - 124) < 0.01)
  assert.ok(state('cup').water)
  const remaining = w.devices.patches.reduce((n, p) => n + p.ml, 0)
  assert.ok(Math.abs(remaining - 63) < 0.01)
  assert.equal(state('jar').amount, 0)
})
test('station dispenser, reading, candle and reset do not cross worlds or run in simple scenes', (t) => {
  const { w, state, tick, mod, props } = setup(t)
  assert.ok(w.take('cup'))
  mod.action()
  assert.equal(state('cup').amount, 194)
  assert.ok(w.toggle('fridge'))
  tick(46)
  props.get('cup').position.set(1, 1.2, 1.2)
  assert.ok(mod.action())
  assert.equal(state('cup').amount, 350)
  assert.ok(state('cup').water)
  assert.ok(w.place(1.5, 2, 'counter'))
  assert.ok(w.take('tearoom'))
  mod.action()
  assert.equal(state('tearoom').page, 1)
  assert.ok(w.place(2.38, 2.1, 'counter'))
  assert.ok(w.take('wick'))
  mod.action()
  tick(10)
  assert.ok(state('wick').lit)
  const map = new Map(),
    storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }
  const store = persistence(w, 'fixture', storage, () => assert.fail())
  store.save(true)
  const copy = compile(base())
  persistence(copy, 'fixture', storage, () => assert.fail())
  assert.ok(copy.devices.things.get('wick').lit)
  assert.ok(store.reset())
  const fresh = compile(base())
  persistence(fresh, 'fixture', storage, () => assert.fail())
  assert.ok(!fresh.devices.things.get('wick').lit)
  assert.equal(fresh.devices.things.get('tearoom').page, 0)
  const simple = base()
  simple.objects = simple.objects.filter((x) => !x.asset)
  delete simple.style
  assert.equal(compile(simple).devices.things.size, 0)
  const legacy = snapshot(fresh)
  delete legacy.devices
  assert.ok(restore(compile(base()), legacy))
})
test('strong impacts fracture a vessel and release its volume, shards sweep without stale collision', async (t) => {
  const { w, tick, state } = setup(t)
  const sim = await createPhysics(w)
  t.after(() => sim.dispose())
  assert.ok(w.take('cup'))
  assert.ok(sim.launch({ x: 2, y: 1.4, z: 3.46 }, { x: 0, y: -1, z: 0 }, 1))
  for (let i = 0; i < 120; i++) {
    sim.step(1 / 60)
    tick()
  }
  assert.equal(state('cup').broken, true)
  assert.equal(state('cup').amount, 0)
  assert.ok(w.devices.patches.some((p) => Math.abs(p.ml - 240) < 0.01))
  assert.ok(w.take('cup'))
  assert.equal(w.player.held, null)
  assert.equal(w.target('cup'), null)
  const copy = compile(base())
  restore(copy, snapshot(w))
  assert.ok(copy.props[0].broken)
  assert.equal(copy.target('cup'), null)
  assert.ok(w.take('jar'))
  assert.ok(sim.launch({ x: 2, y: 0.17, z: 3.42 }, { x: 0, y: -1, z: 0 }, 0))
  for (let i = 0; i < 100; i++) {
    sim.step(1 / 60)
    tick()
  }
  assert.ok(!state('jar').broken)
})
test('per-scene extension lifecycle is local, liquids use the same section for height and outflow', (t) => {
  const section = liquidSection([
    [0.034, 0],
    [0.034, 0.1],
  ])
  assert.ok(Math.abs(section.capacity - Math.PI * 0.034 ** 2 * 0.1e6) < 1e-3)
  for (const x of [0.05, 0.35, 0.9]) {
    const height = section.height(0.6, 0.8, x)
    assert.ok(Math.abs(section.fraction(0.6, 0.8, height) - x) < 0.001)
  }
  const events = []
  const { w, tick } = setup(t, base(), [
    () => ({ event: (e) => events.push(e.type), dispose: () => events.push('end') }),
  ])
  assert.ok(components(w.props[0]).includes('LiquidContainer'))
  assert.ok(components(w.plan.objects[0]).includes('Powered'))
  assert.ok(w.toggle('fridge'))
  tick(44)
  assert.deepEqual(events, ['power'])
  t.after(() => assert.equal(events.at(-1), 'end'))
})

import {
  switchBank,
  milestone,
  countertop,
  printJob,
  liftTransfer,
  weatherCycle,
  traffic,
  companion,
} from '../dist/devicesExtensions.js'

test('device modules sequence power, switch banks, lift arrival and progress independently', async (t) => {
  const plan = base()
  plan.objects.push(
    { id: 'lamp', type: 'lamp', at: [0.42, 3], size: [0.36, 1.3, 0.36] },
    { id: 'printer', type: 'box', asset: 'appliance.printer', at: [4.7, 3], size: [0.65, 0.85, 0.67] },
    { id: 'call', type: 'box', asset: 'appliance.lift', at: [5.58, 4.2], size: [0.36, 0.8, 0.42] },
  )
  let done = 0,
    arrived = 0,
    qty = 0,
    phase,
    part = 0
  const { w, tick, mod } = setup(t, plan, [
    switchBank('screen', ['lamp']),
    milestone(
      [
        { id: 'screen', type: 'power', active: true },
        { id: 'cup', type: 'use' },
      ],
      () => done++,
    ),
    countertop('cup', (v) => (qty = v)),
    printJob('printer', 0.35, (v) => (part = v)),
    weatherCycle([{ seconds: 1, settings: { weather: 'rain', hour: 18 } }], (v) => (phase = v.weather)),
    liftTransfer('call', 0.3, () => arrived++),
  ])
  assert.ok(w.toggle('screen'))
  tick()
  assert.ok(w.lamps.get('lamp'))
  assert.ok(w.take('cup'))
  mod.action()
  assert.ok(w.toggle('printer'))
  assert.ok(w.toggle('call'))
  tick(50)
  await Promise.resolve()
  assert.equal(done, 1)
  assert.equal(arrived, 1)
  assert.equal(qty, 194)
  assert.equal(phase, 'rain')
  assert.equal(part, 1)
  assert.equal(w.devices.stations.get('printer').active, false)
})

test('optional traffic and companion follow waypoints without modifying the source', (t) => {
  const actor = new T.Group()
  actor.name = 'passerby'
  const { scene, tick } = setup(t, base(), [
    traffic(actor, [
      [1, -6],
      [5, -6],
    ]),
    companion(actor, [
      [3.6, 3.8],
      [5.3, 3.8],
    ]),
  ])
  tick(20)
  const clones = scene.children.filter((g) => g.name === 'passerby')
  assert.equal(clones.length, 2)
  assert.ok(clones[0].position.x > 1)
  assert.ok(clones[1].position.x > 3.6)
  assert.equal(actor.position.x, 0)
  t.after(() => assert.ok(clones.every((n) => n.parent === null)))
})
