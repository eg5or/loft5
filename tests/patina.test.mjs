import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { compile } from '../dist/world.js'
import { Library } from '../dist/collection-mesh.js'
import { patinaMap } from '../dist/effects-bake.js'
import { looseContacts } from '../dist/effects-contact.js'
import { zoneCache } from '../dist/effects-zones.js'
import { buildScene, release } from '../dist/scene.js'

const setup = () =>
  compile({
    version: 1,
    units: 'm',
    height: 2.8,
    clutter: 1,
    spawn: { at: [4, 4], yaw: 0 },
    doors: [],
    rooms: [{ id: 'room', at: [0, 0], size: [8, 8] }],
    objects: [
      { id: 'desk', type: 'table', asset: 'desk.writer', size: [2.13, 0.77, 0.73], yaw: 90, at: [3, 3] },
    ],
    props: [{ id: 'cup', kind: 'mug', at: [3, 3.8], size: [0.135, 0.098, 0.1], y: 0.77 }],
  })

test('interleaved patina is deterministic and shared across finishes and tier changes', () => {
  const a = patinaMap(),
    b = patinaMap()
  assert.deepEqual(a.image.data, b.image.data)
  assert.equal(a.image.data.length, 256 * 256 * 4)
  assert.ok(a.generateMipmaps)
  for (let k = 0; k < 4; k++) {
    const channel = a.image.data.filter((_, i) => i % 4 === k)
    assert.ok(new Set(channel).size > 90)
    if (k === 3) assert.ok(channel.filter((x) => x > 0).length < channel.length / 25)
  }
  a.dispose()
  b.dispose()
  const w = setup(),
    cache = zoneCache(w, {})
  const surfaces = ['wood', 'leather', 'leaf', 'brass', 'plaster'].map((kind) => {
    const mesh = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())
    cache.register(mesh, w.plan.rooms[0], kind)
    return mesh
  })
  const masks = new Set()
  for (const quality of ['high', 'low', 'medium']) {
    cache.update(new T.Vector3(4, 1, 4), new T.Vector3(0, 1, 0), { quality })
    for (const mesh of surfaces) {
      const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
      mesh.material.onBeforeCompile(shader)
      masks.add(shader.uniforms.loftPatina.value)
    }
  }
  assert.equal(masks.size, 1)
  let releases = 0
  for (const t of masks) t.addEventListener('dispose', () => releases++)
  cache.clear()
  cache.clear()
  assert.equal(releases, 1)
  surfaces.forEach((m) => release(m))
})

test('indexed bevels keep every reference position, normal, projected UV and triangle', () => {
  const w = setup(),
    lib = new Library(w)
  for (const [a, b, c, r] of [
    [0.72, 0.1, 1.12, 0.01],
    [0.012, 2.4, 0.034, 0.02],
    [0.2, 0.2, 0.2, 0.09],
  ]) {
    const g = new T.Group(),
      batch = lib.batch(g, w.plan.objects[0])
    batch.box('oak', 0xffffff, 0, 0, 0, a, b, c, r)
    const actual = batch.build().get('oak').geometry
    const ref = new RoundedBoxGeometry(a, b, c, 1, Math.min(0.46 * a, 0.46 * b, 0.46 * c, r))
    assert.ok(actual.attributes.position.count <= 56)
    assert.equal(actual.index.count, ref.attributes.position.count)
    const expanded = actual.toNonIndexed()
    for (const name of ['position', 'normal']) {
      const values = ref.attributes[name].array
      assert.ok(expanded.attributes[name].array.every((n, i) => Math.abs(values[i] - n) < 1e-6))
    }
    const { position: p, normal: n } = ref.attributes
    for (let i = 0; i < p.count; i++) {
      const x = Math.abs(n.getX(i)),
        y = Math.abs(n.getY(i)),
        z = Math.abs(n.getZ(i))
      assert.ok(
        Math.abs((x > Math.max(y, z) ? p.getZ(i) : p.getX(i)) - expanded.attributes.uv.getX(i)) < 1e-6,
      )
      assert.ok(
        Math.abs((y > Math.max(x, z) ? p.getZ(i) : p.getY(i)) - expanded.attributes.uv.getY(i)) < 1e-6,
      )
    }
    ref.dispose()
    expanded.dispose()
    release(g)
  }
})

test('one contact pass follows a turned desk, LOD, a carried cup and a switched lamp', (t) => {
  const w = setup(),
    { scene, sync } = buildScene(w)
  const lamp = new T.PointLight(0xffcc88, 1, 3)
  lamp.position.set(2, 1.5, 3.8)
  scene.add(lamp)
  const api = looseContacts(scene, w)
  t.after(() => {
    api.dispose()
    release(scene)
  })
  const mesh = scene.getObjectByName('loft5/contacts')
  const details = scene.getObjectByName('loft5/still-life')
  const { footprint, penumbra } = mesh.geometry.attributes
  api.update(true)
  const n = mesh.count
  assert.ok(n > 2)
  assert.ok(Math.abs(footprint.getX(0) - (3 - 0.135 * 0.14)) < 1e-5)
  assert.ok(penumbra.getX(0) > 0)
  const uploads = footprint.version
  api.update(true)
  assert.equal(footprint.version, uploads)
  lamp.intensity = 0
  api.update(true)
  assert.equal(penumbra.getX(0), 0)
  w.player.held = w.props[0]
  api.update(true)
  assert.equal(mesh.count, n - 1)
  details.visible = false
  api.update(true)
  assert.ok(mesh.count >= 1 && mesh.count < n - 1)
  const start = footprint.getX(0)
  assert.ok(w.relocate('desk', 5.5, 3))
  sync()
  api.update(true)
  assert.ok(Math.abs(footprint.getX(0) - start - 2.5) < 0.00001)
  details.visible = true
  api.update(false)
  assert.equal(mesh.visible, false)
  api.update(true)
  assert.equal(mesh.count, n - 1)
})

test('a live wick moves with the prop and stays inside the three-source budget', async (t) => {
  const { devices } = await import('../dist/devices.js')
  const { createEffects } = await import('../dist/effects.js')
  const plan = setup().plan
  plan.props = [
    {
      id: 'flame',
      kind: 'box',
      size: [0.085, 0.12, 0.085],
      at: [3, 3.8],
      y: 0.77,
      components: { Flammable: true },
    },
  ]
  for (let i = 0; i < 4; i++)
    plan.objects.push({ id: 'lamp' + i, type: 'lamp', at: [1 + i * 1.1, 1], size: [0.3, 1.4, 0.3], on: true })
  const w = compile(plan)
  const { scene, props, sync } = buildScene(w)
  const camera = new T.PerspectiveCamera()
  camera.position.set(3, 1.45, 3.88)
  const effects = createEffects({ extensions: { has: () => false } }, scene, camera, w)
  const system = devices(scene, w, props, () => {})
  const light = scene.getObjectByName('loft5/wick')
  t.after(() => {
    system.dispose()
    effects.dispose()
    release(scene)
  })
  const tick = () => {
    sync()
    system.step(0.02, camera, true)
    effects.update(0.02, { quality: 'high', volume: true, hour: 21, weather: 'clear', muted: true })
    const slots = []
    scene.traverseVisible((n) => {
      if (n.isPointLight && !n.userData.loftDay) slots.push(n)
    })
    assert.equal(slots.length, 3)
  }
  tick()
  assert.equal(light.intensity, 0)
  const state = w.devices.things.get('flame')
  state.lit = true
  tick()
  assert.ok(light.visible && light.intensity > 0 && light.distance < 1 && !light.castShadow)
  const point = light.getWorldPosition(new T.Vector3())
  w.props[0].x += 0.15
  tick()
  assert.ok(Math.abs(light.getWorldPosition(new T.Vector3()).x - point.x - 0.15) < 1e-6)
  w.props[0].moving = true
  tick()
  assert.equal(light.intensity, 0)
})

test('blades have full length UVs and folded curtain sheets use a single colour pass', () => {
  const plan = setup().plan
  plan.style = 'residence'
  plan.windows = [{ id: 'opening', room: 'room', side: 'west', offset: 3, width: 2, sill: 0.2, height: 2 }]
  plan.objects.push({ id: 'plant', type: 'box', asset: 'plant.ficus', at: [1, 6], size: [0.55, 1.72, 0.59] })
  const { scene } = buildScene(compile(plan))
  try {
    let panels = 0,
      blades = 0
    scene.traverse((node) => {
      if (node.userData.drape) {
        assert.ok(node.material.forceSinglePass && node.material.side === T.DoubleSide)
        panels++
      }
    })
    scene.getObjectByName('plant').traverse((m) => {
      if (!m.geometry) return
      const { uv } = m.geometry.attributes
      for (let i = 0; i < uv.count; i++) {
        if (uv.getX(i) < 2) continue
        assert.ok(uv.getX(i) <= 3 && uv.getY(i) >= 0 && uv.getY(i) <= 1)
        blades++
      }
    })
    assert.equal(panels, 2)
    assert.ok(blades > 100)
  } finally {
    release(scene)
  }
})
