import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compile, validate, components } from '../dist/index.js'
import { persistence } from '../dist/storage.js'
import { createPhysics } from '../dist/physics.js'
import { qualityController } from '../dist/performance.js'
import { buildScene, pick, release } from '../dist/scene.js'
import { Raycaster, Vector3 } from 'three'
const example = (name = 'apartment') =>
  JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url)))
const base = () => ({
  version: 1,
  units: 'm',
  height: 3,
  spawn: { at: [2, 4.6], yaw: 0 },
  rooms: [{ id: 'room', at: [0, 0], size: [4, 5] }],
  doors: [],
  objects: [],
  props: [],
})

test('sofa contacts follow furniture relocation, standing returns to clear floor', () => {
  const data = base()
  const sofa = { id: 's', at: [1.2, 3], size: [1.5, 0.9, 0.98], type: 'sofa' }
  data.objects.push(sofa)
  const w = compile(data)
  assert.deepEqual(components(sofa), ['Sittable'])
  assert.ok(!w.relocate('s', -1, 2))
  assert.ok(w.relocate('s', 2, 3))
  assert.ok(w.sit('s'))
  assert.equal(w.position.x, 2)
  const seated = { ...w.position }
  w.move(2, 2)
  assert.deepEqual(w.position, seated)
  assert.ok(!w.jump() && !w.relocate('s', 3, 2))
  assert.ok(w.stand() && w.clear(w.position.x, w.position.z))
  assert.ok(w.position.z > 3.5)
})
test('squeeze in a 36 cm passage and ascend treads only from shallow end', () => {
  const plan = base()
  plan.objects = [1.32, 2.68].map((x, i) => ({
    id: 'side' + i,
    type: 'box',
    size: [1, 1, 1.3],
    at: [x, 3.35],
  }))
  plan.objects.push({ id: 'rise', type: 'stairs', size: [1, 0.72, 1.6], at: [2, 1.4] })
  const w = compile(plan)
  w.move(0, -1.3)
  w.integrate(0.4)
  assert.ok(w.player.squeeze > 0.8)
  w.move(0, -2.5)
  assert.ok(Math.abs(w.player.y - 0.72) < 0.001)
  w.integrate(0.2, true)
  assert.ok(w.player.crouch > 0.85 && !w.jump())
  w.integrate(0.4, false)
  assert.ok(w.jump() && !w.jump())
  for (let i = 0; i < 18; i++) w.integrate(1 / 60)
  assert.ok(w.player.y > 0.95)
  for (let i = 0; i < 65; i++) w.integrate(1 / 60)
  assert.ok(w.player.grounded)
  w.move(0, 3.8)
  assert.equal(w.player.y, 0)
  w.position.x = 0.5
  w.position.z = 0.8
  w.move(1.5, 0)
  assert.ok(w.position.x < 1.51)
})
test('independent drawers slide with colliders and do not open through a player', () => {
  const p = base()
  p.objects = [0.86, 3.14].map((x, i) => ({
    id: 'drawer' + i,
    at: [x, 0.61],
    size: [1.16, 0.94, 0.62],
    type: 'cabinet',
  }))
  const w = compile(p)
  const { scene, sync } = buildScene(w)
  w.position.x = 0.86
  w.position.z = 1.3
  assert.ok(!w.toggle('drawer0'))
  w.position.z = 2.2
  const ray = new Raycaster(new Vector3(0.86, 0.7, 2.2), new Vector3(0, 0, -1), 0, 2.7)
  scene.updateMatrixWorld()
  assert.equal(pick(w, scene, ray).id, 'drawer0')
  assert.ok(w.toggle('drawer0'))
  w.update(0.7)
  sync()
  assert.deepEqual(
    w.drawers.map((d) => d.progress),
    [1, 0],
  )
  assert.ok(!w.clear(0.86, 1.34))
  assert.ok(w.toggle('drawer1') && w.toggle('drawer0'))
  w.update(1)
  assert.deepEqual(
    w.drawers.map((d) => d.progress),
    [0, 1],
  )
  release(scene)
})
test('prop support clearance, reach, floor handoff and moving surface', () => {
  const a = example(),
    w = compile(a)
  assert.ok(!w.take('wine'))
  w.position.x = -0.8
  w.position.z = 3.1
  assert.ok(w.take('clay-cup'))
  assert.ok(!w.take('atlas'))
  assert.ok(!w.place(-1.16, 2.22, 'oak'))
  assert.ok(!w.place(0.05, 2.2, 'oak'))
  assert.ok(w.place(-0.7, 2.28, 'oak'))
  const p = w.props.find((p) => p.id === 'clay-cup')
  assert.ok(w.relocate('oak', -0.61, 2.19))
  assert.ok(Math.abs(p.x + 0.6) < 0.0001)
  assert.ok(w.take('clay-cup') && w.place(-0.7, 2.84))
  assert.equal(p.y, 0.105 / 2)
})
test('throw uses Rapier CCD at 120 Hz, weight, friction and bounce, no wall escape', async (t) => {
  const fly = async (mass, bounce, friction, strength) => {
    const p = base()
    p.props = [{ id: 'cube', kind: 'box', size: [0.12, 0.12, 0.12], mass, bounce, friction, at: [2, 3.96] }]
    const w = compile(p),
      physics = await createPhysics(w)
    t.after(() => physics.dispose())
    assert.ok(w.take('cube'))
    assert.ok(physics.launch({ x: 2, y: 1.55, z: 4.08 }, { x: 0, y: -0.09, z: -1 }, strength))
    const item = w.props[0]
    let hit = false,
      apex = 0,
      z = 0.0
    for (let i = 0; i < 840; i++) {
      physics.step(1 / 120)
      if (i === 22) z = item.z
      if (item.y < 0.11) hit = true
      if (hit) apex = Math.max(apex, item.y)
      assert.ok(item.y > 0 && item.z > 0.01 && item.z < 4.99)
    }
    assert.ok(!item.moving)
    return { z, apex, end: item.z }
  }
  const light = await fly(0.25, 0.65, 0.26, 1),
    heavy = await fly(8, 0.12, 1.25, 1)
  assert.ok(light.z < heavy.z)
  const soft = await fly(1, 0, 1.2, 0),
    bouncy = await fly(1, 0.95, 0.18, 0)
  assert.ok(bouncy.apex > soft.apex + 0.12)
  const smooth = await fly(1, 0.01, 0.015, 0.41),
    rough = await fly(1, 0.01, 1.95, 0.41)
  assert.ok(Math.abs(smooth.end - rough.end) > 0.02)
})
test('storage isolates scenes, migrates v1, preserves corrupt data, reloads and resets', () => {
  const map = new Map(),
    storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }
  const v1 = JSON.stringify({
    version: 1,
    lights: { linen: false },
    props: [{ id: 'film', at: [1.15, 3.76], y: 0 }],
  })
  map.set('loft5:a:v1', v1)
  let errors = 0
  function enter(key = 'a') {
    const w = compile(example()),
      s = persistence(w, key, storage, () => errors++)
    return { w, s }
  }
  const { w, s } = enter()
  assert.equal(w.lamps.get('linen'), false)
  assert.equal(w.props.find((p) => p.id === 'film').x, 1.15)
  assert.ok(w.toggle('dining-door') && w.toggle('lowboard'))
  s.save()
  assert.equal(enter().w.drawers[0].open, true)
  assert.ok(enter().w.doors[1].open)
  assert.ok(!enter('b').w.doors[1].open)
  assert.equal(map.get('loft5:a:v1'), v1)
  assert.ok(s.reset())
  assert.ok(!enter().w.doors[1].open && enter().w.lamps.get('linen'))
  map.set('loft5:a:v2', 'corrupt')
  const broken = enter()
  broken.w.toggle('linen')
  broken.s.save()
  assert.equal(map.get('loft5:a:v2'), 'corrupt')
  assert.equal(errors, 1)
})
test('bad support, unknown references and window placement produce field-specific issues', () => {
  const p = example()
  p.windows[0].side = 'north'
  p.props[0].y = 2
  const issues = validate(p)
  assert.ok(issues.some((i) => i.path === 'windows[0]'))
  assert.ok(issues.some((i) => i.path === 'props[0].at'))
})
test('quality ignores sleep and idle, steps down after sustained slow rendering and recovers', () => {
  const auto = qualityController('high')
  for (let i = 0; i < 150; i++) {
    assert.equal(auto.sample(1 / 12, false), 'high')
    assert.equal(auto.sample(1, true), 'high')
  }
  for (let i = 0; i < 60; i++) auto.sample(0.08, true)
  assert.equal(auto.sample(0.08, true), 'medium')
  for (let i = 0; i < 1200; i++) auto.sample(1 / 60, true)
  assert.equal(auto.sample(0.01, true), 'high')
})
test('Rapier follows relocated supports after the physics world has been created', async (t) => {
  const plan = base()
  plan.objects.push({ id: 'supply', type: 'table', at: [1, 1], size: [1.2, 0.8, 0.86] })
  plan.props.push({ id: 'cube', kind: 'box', size: [0.12, 0.12, 0.12], mass: 0.25, at: [2, 4] })
  const w = compile(plan),
    physics = await createPhysics(w)
  t.after(() => physics.dispose())
  assert.equal(w.relocate('supply', 2, 3.54), false) // loose cube blocks the new position
  assert.ok(w.take('cube'))
  assert.ok(w.relocate('supply', 2, 3.54))
  assert.ok(physics.launch({ x: 2, y: 1.55, z: 3.54 }, { x: 0, y: 0, z: -1 }, 0))
  for (let i = 0; i < 600; i++) physics.step(1 / 120)
  assert.equal(w.props[0].moving, false)
  assert.ok(Math.abs(w.props[0].y - 0.86) < 0.01)
})
