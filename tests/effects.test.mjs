import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { bakeZone, finishMap, finishes, measurePane } from '../dist/effects-bake.js'
import { skyAt } from '../dist/effects-weather.js'
import { mirrorView, optics } from '../dist/effects-post.js'
import { warmRooms, zoneCache, budgets } from '../dist/effects-zones.js'
import { compile } from '../dist/world.js'

function rooms() {
  return compile({
    version: 1,
    units: 'm',
    height: 2.8,
    spawn: { at: [3, 5], yaw: 0 },
    rooms: [
      { id: 'south', at: [0, 0], size: [6, 6] },
      { id: 'north', at: [0, -6], size: [6, 6] },
      { id: 'other', at: [6, 0], size: [6, 6] },
    ],
    doors: [{ id: 'door', at: [2, 0], width: 1.1, between: ['north', 'south'] }],
    objects: [
      { id: 'table', at: [3, 2], type: 'table', size: [2, 0.8, 1], yaw: 90 },
      { id: 'left', at: [1, 5], type: 'lamp', size: [0.45, 1.6, 0.45] },
      { id: 'right', at: [5, 5], type: 'lamp', size: [0.45, 1.6, 0.45] },
    ],
  })
}

test('rotated, scaled panes agree with the sky direction, including parent transforms', () => {
  const parent = new T.Group()
  parent.position.set(1, 2, 3)
  parent.rotation.y = Math.PI / 2
  const mesh = new T.Mesh(new T.PlaneGeometry(1, 2))
  mesh.scale.set(3, 1.25, 1)
  mesh.position.z = 0.05
  parent.add(mesh)
  const pane = measurePane(mesh)
  assert.deepEqual(pane.center.toArray(), [1.05, 2, 3])
  assert.equal(pane.width, 3)
  assert.equal(pane.height, 2.5)
  assert.ok(pane.normal.x > 0.9999)
  assert.ok(pane.normal.dot(skyAt(8, 'clear').direction) > 0)
  assert.ok(pane.normal.dot(skyAt(16, 'clear').direction) < 0)
  assert.equal(skyAt(0, 'clear').beam, 0)
  assert.ok(skyAt(12, 'rain').beam < skyAt(12, 'clear').beam)
  assert.ok(skyAt(12, 'rain').light < skyAt(12, 'snow').light)
  assert.ok(skyAt(12, 'snow').light < skyAt(12, 'clear').light)
})

test('baked channels have independent illumination and contact footprints; switches invalidate only bounce', () => {
  const world = rooms(),
    room = world.plan.rooms[0]
  const window = { center: new T.Vector3(0, 1, 3), normal: new T.Vector3(1, 0, 0), width: 2.2, height: 1.6 }
  const { texture, relight } = bakeZone(room, world.plan.objects, [window], 32)
  const { width, data } = texture.image
  const sample = (x, z, k) => data[(Math.floor(z * 32) * width + Math.floor(x * 32)) * 4 + k]
  assert.ok(sample(3.4, 2.86, 0) < sample(3, 2, 0) * 0.5)
  assert.ok(sample(0.05, 1, 0) < sample(0.5, 1, 0))
  assert.ok(sample(0.6, 3, 1) > sample(5.4, 3, 1))
  const original = data.slice()
  world.toggle('left')
  relight(world.lamps)
  const version = texture.version
  assert.ok(sample(1, 5, 2) > sample(5, 5, 2) + 128)
  relight(world.lamps)
  assert.equal(texture.version, version)
  world.toggle('left')
  world.toggle('right')
  relight(world.lamps)
  assert.ok(sample(1, 5, 2) + 128 < sample(5, 5, 2))
  for (let i = 0; i < original.length; i++) if (i % 4 !== 2) assert.equal(data[i], original[i])
})

test('deterministic PBR tiles encode albedo, roughness and both slopes at physical scale', () => {
  for (const kind of Object.keys(finishes)) {
    const texture = finishMap(kind, 128)
    const { data } = texture.image
    assert.deepEqual(data, finishMap(kind, 128).image.data)
    assert.equal(texture.wrapT, T.RepeatWrapping)
    assert.ok(texture.generateMipmaps)
    assert.ok(finishes[kind][0] > 0)
    for (let c = 0; c < 4; c++) assert.ok(new Set(data.filter((_, i) => i % 4 === c)).size > 4)
  }
  assert.equal(finishes.floor[0] / 18, 0.2)
  assert.equal(finishes.tile[0], 0.6)
  assert.ok(finishes.concrete[1] > finishes.tile[1])
})

test('door priority, zone eviction, relocation and mobile budgets', () => {
  const world = rooms(),
    eye = new T.Vector3(3, 1.59, 5),
    sun = skyAt(12, 'clear').direction
  assert.deepEqual([...warmRooms(world, eye, 3)], ['south'])
  world.toggle('door')
  assert.deepEqual([...warmRooms(world, eye, 3)], ['south', 'north'])
  assert.deepEqual([...warmRooms(world, eye, 1)], ['south'])
  assert.ok(budgets.low.density < budgets.high.density)
  assert.ok(budgets.low.detail < budgets.high.detail)
  const cache = zoneCache(world, {})
  const chair = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())
  const original = chair.material
  cache.register(chair, world.plan.rooms[0], 'wood', 'table')
  cache.update(eye, sun, { quality: 'low' })
  assert.notEqual(chair.material, original)
  let disposed = 0
  chair.material.addEventListener('dispose', () => disposed++)
  assert.ok(world.relocate('table', 9, 3))
  cache.update(eye, sun, { quality: 'low' })
  assert.equal(disposed, 1)
  assert.equal(chair.material, original)
  cache.update(eye.set(11, 1.6, 1), sun, { quality: 'high' })
  assert.notEqual(chair.material, original)
  cache.clear()
  assert.equal(chair.material, original)
})

test('mirror projection stays locked to the slab through walk, pitch and roll, clipping only below it', () => {
  const camera = new T.PerspectiveCamera(64, 1.7, 0.035, 180)
  const mirror = mirrorView()
  const floor = new T.Vector3(1, 0, -2)
  for (let i = 0; i < 80; i++) {
    camera.position.set(i * 0.025, 1.6 + Math.sin(i / 8) * 0.022, 1.7 - 0.014 * i)
    camera.rotation.set(-0.33 + 0.15 * Math.cos(i / 7), 0.1 * Math.sin(i / 3), 0.01 * Math.cos(i / 5), 'YXZ')
    assert.ok(mirror.aim(camera))
    const eye = floor.clone().project(camera),
      reflected = floor.clone().applyMatrix4(mirror.projection)
    assert.ok(Math.abs(eye.x + reflected.x) < 1e-8)
    assert.ok(Math.abs(eye.y - reflected.y) < 1e-8)
    assert.ok(floor.clone().setY(0.1).project(mirror.view).z > -1)
    assert.ok(floor.clone().setY(-0.1).project(mirror.view).z < -1)
  }
  camera.rotation.set(1.5, 0, 0)
  assert.equal(mirror.aim(camera), false)
})

test('post passes independently toggle and restore render target, counters and visible floors after failure', () => {
  const floor = new T.Mesh(),
    scene = new T.Scene(),
    camera = new T.PerspectiveCamera()
  camera.position.y = 1.6
  const previous = new T.WebGLRenderTarget(1, 1)
  let target = previous,
    count = 0,
    fail = false
  const renderer = {
    info: {
      autoReset: true,
      reset() {
        count = 0
      },
    },
    extensions: { has: () => false },
    getDrawingBufferSize: (size) => size.set(100, 100),
    getRenderTarget: () => target,
    setRenderTarget: (value) => {
      target = value
    },
    render(node, view) {
      count++
      if (node === scene) assert.equal(floor.visible, view === camera)
      if (fail) throw new Error('injected')
    },
  }
  const post = optics(renderer, scene, camera)
  for (const [options, passes] of [
    [{}, 1],
    [{ exposure: true }, 3],
    [{ bloom: true }, 3],
    [{ reflections: true }, 2],
    [{ reflections: true, exposure: true, bloom: true }, 5],
  ]) {
    post.render(0.02, { quality: 'low', ...options }, [floor])
    assert.equal(count, passes)
    assert.equal(target, previous)
    assert.equal(renderer.info.autoReset, true)
  }
  fail = true
  assert.throws(() => post.render(0.02, { quality: 'high', reflections: true }, [floor]), /injected/)
  assert.equal(floor.visible, true)
  assert.equal(renderer.info.autoReset, true)
  assert.equal(target, previous)
  post.dispose()
})

test('loose prop contacts are clipped at a tabletop, disappear in hand and fade while airborne', async () => {
  const { contactPatch } = await import('../dist/effects-contact.js')
  const { loose } = await import('../dist/furniture.js')
  const world = rooms()
  const mug = loose({ id: 'mug', kind: 'mug', at: [3.44, 2], y: 0.8, size: [0.1, 0.13, 0.1] })
  const patch = contactPatch(world, mug)
  assert.equal(patch.x1, 3.5)
  assert.ok(patch.y > 0.8 && patch.y < 0.81)
  world.player.held = mug
  assert.equal(contactPatch(world, mug), undefined)
  world.player.held = null
  mug.y += 0.08
  assert.ok(contactPatch(world, mug).strength < patch.strength)
  mug.y += 0.3
  assert.equal(contactPatch(world, mug), undefined)
})

test('quality changes keep shader identity and update texture density without growing the lamp budget', () => {
  const world = rooms(),
    eye = new T.Vector3(3, 1.59, 5),
    sun = skyAt(12, 'clear').direction
  const cache = zoneCache(world, {})
  const floor = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial())
  cache.register(floor, world.plan.rooms[0], 'floor')
  for (let i = 0; i < 8; i++) {
    const lamp = new T.PointLight()
    lamp.position.set(i, 1, 2)
    cache.lights.push({ lamp, distance: 0 })
  }
  cache.update(eye, sun, { quality: 'high' })
  const material = floor.material
  const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
  material.onBeforeCompile(shader)
  const detail = shader.uniforms.loftDetail
  const field = shader.uniforms.loftField
  const initial = detail.value.image.width
  const width = field.value.image.width
  for (const quality of ['low', 'high', 'medium', 'low']) {
    cache.update(eye, sun, { quality })
    assert.equal(floor.material, material)
    assert.equal(cache.lights.filter(({ lamp }) => lamp.visible).length, 3)
    if (quality === 'low') {
      assert.ok(detail.value.image.width < initial)
      assert.ok(field.value.image.width < width)
    }
  }
  cache.clear()
})
