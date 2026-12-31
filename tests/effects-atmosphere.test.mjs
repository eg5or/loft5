import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compile } from '../dist/world.js'
import { buildScene, release } from '../dist/scene.js'
import { createEffects } from '../dist/effects.js'
import { cityAtlas } from '../dist/atmosphere-sky.js'
import { lightDust, roomShadow } from '../dist/atmosphere.js'
import { skyAt, skyUniforms } from '../dist/effects-weather.js'
import { looseContacts } from '../dist/effects-contact.js'

function rooms() {
  return compile({
    id: 'sample',
    style: 'residence',
    version: 1,
    units: 'm',
    height: 2.9,
    spawn: { at: [2, 3], yaw: 0 },
    rooms: [
      { id: 'one', at: [0, 0], size: [4, 4] },
      { id: 'two', at: [4, 0], size: [5, 4] },
    ],
    windows: [
      { id: 'west', room: 'one', side: 'west', offset: 2, width: 2, height: 1.75, sill: 0.5 },
      { id: 'south', room: 'two', side: 'south', offset: 2, width: 2, height: 1.75, sill: 0.5 },
    ],
    doors: [{ id: 'pass', at: [4, 2], between: ['one', 'two'], width: 1, open: true }],
    objects: [{ id: 'seat', at: [2, 0.6], type: 'sofa', asset: 'sofa.lagoon', size: [2.65, 0.91, 1] }],
    props: [{ id: 'cup', kind: 'mug', at: [2, 2], y: 0, size: [0.1, 0.13, 0.1] }],
  })
}

test('the facade atlas is seeded linear data and preserves independent occupancy and silhouette channels', () => {
  const a = cityAtlas(91),
    b = cityAtlas(91),
    c = cityAtlas(92)
  assert.deepEqual(a.image.data, b.image.data)
  assert.notDeepEqual(a.image.data, c.image.data)
  assert.equal(a.wrapS, T.RepeatWrapping)
  assert.equal(a.wrapT, T.ClampToEdgeWrapping)
  assert.equal(a.colorSpace, T.NoColorSpace)
  const { data, width, height } = a.image
  assert.ok(data.byteLength <= 4 * 1024 * 1024)
  let lamps = 0
  for (let i = 0; i < width * height; i++)
    if (data[i * 4 + 2]) {
      lamps++
      assert.equal(data[i * 4 + 3], 255)
    }
  assert.ok(lamps > 80)
  for (let i = 0; i < width; i++) {
    assert.equal(data[i * 4 + 3], 255)
    assert.equal(data[((height - 1) * width + i) * 4 + 3], 0)
  }
  for (const tex of [a, b, c]) tex.dispose()
})

test('one dust draw follows actual daylight, the active room and settings', () => {
  const scene = new T.Scene(),
    sky = skyUniforms()
  const pane = { center: new T.Vector3(0, 1.4, 2), normal: new T.Vector3(1, 0, 0), width: 2.1, height: 2.2 }
  const room = rooms().plan.rooms[0]
  const eye = new T.Vector3(1, 1.6, 2)
  const dust = lightDust(scene, [{ pane, room }], sky)
  const points = scene.getObjectByName('loft5/light-dust')
  sky.loftSun.value.copy(skyAt(15.5, 'clear').direction)
  sky.loftBeam.value = 0.9
  dust.update(eye, true, 'high')
  assert.ok(points.visible)
  assert.equal(points.geometry.drawRange.count, 218)
  dust.update(eye, true, 'medium')
  assert.equal(points.geometry.drawRange.count, 90)
  dust.update(eye, true, 'low')
  assert.equal(points.visible, false)
  dust.update(eye, false, 'high')
  assert.equal(points.visible, false)
  dust.update(eye.setX(6), true, 'high')
  assert.equal(points.visible, false)
  sky.loftSun.value.copy(skyAt(8, 'clear').direction)
  dust.update(eye.setX(2), true, 'high')
  assert.equal(points.visible, false)
  dust.dispose()
  assert.equal(scene.children.length, 0)
})

test('shadow cache is fixed in the room and leaves host-owned renderer settings intact', () => {
  const world = rooms(),
    sun = new T.DirectionalLight(),
    saved = sun.shadow
  const renderer = { shadowMap: { enabled: false } }
  const shadow = roomShadow(renderer, sun, world, 'low')
  assert.equal(sun.shadow.autoUpdate, false)
  assert.equal(sun.shadow.mapSize.x, 512)
  const eye = new T.Vector3(1, 1.62, 1)
  shadow.update(eye)
  assert.ok(sun.shadow.needsUpdate)
  assert.equal(sun.target.position.x, 2)
  sun.shadow.needsUpdate = false
  shadow.update(eye.setX(3.9))
  assert.equal(sun.shadow.needsUpdate, false)
  shadow.update(eye.setX(6))
  assert.ok(sun.shadow.needsUpdate)
  assert.equal(sun.target.position.x, 6.5)
  shadow.dispose()
  assert.equal(renderer.shadowMap.enabled, false)
  assert.equal(sun.castShadow, false)
  assert.equal(sun.shadow, saved)
})

test('glazing shares a single city, portal changes invalidate shadows, unloading restores the original glass', () => {
  const world = rooms(),
    { scene } = buildScene(world)
  const camera = new T.PerspectiveCamera()
  camera.position.set(1, 1.6, 2)
  const renderer = { extensions: { has: () => false }, shadowMap: { enabled: false } }
  const effects = createEffects(renderer, scene, camera, world)
  const glass = (id) => scene.getObjectByName(id).children.find((x) => x.userData.surface === 'glass')
  const west = glass('west'),
    south = glass('south'),
    original = west.material
  const sun = scene.children.find((x) => x.isDirectionalLight)
  const settings = { hour: 16, quality: 'high', weather: 'clear', contacts: true, volume: true, muted: true }
  effects.update(0.02, settings)
  const city = west.material.uniforms.loftCity.value
  assert.equal(city, south.material.uniforms.loftCity.value)
  let disposal = 0
  city.addEventListener('dispose', () => disposal++)
  sun.shadow.needsUpdate = false
  effects.update(0.04, settings)
  assert.equal(sun.shadow.needsUpdate, false)
  scene.userData.zoneRevision = 1
  effects.update(0.04, settings)
  assert.ok(sun.shadow.needsUpdate)
  effects.dispose()
  effects.dispose()
  assert.equal(west.material, original)
  assert.equal(disposal, 1)
  release(scene)
})

test('breaking crockery removes the contact even if physics sleeps and the world revision remains the same', () => {
  const world = rooms(),
    scene = new T.Scene()
  const contacts = looseContacts(scene, world),
    mesh = scene.getObjectByName('loft5/contacts')
  contacts.update(true)
  assert.equal(mesh.count, 1)
  world.props[0].broken = true
  contacts.update(true)
  assert.equal(mesh.count, 0)
  world.props[0].broken = false
  contacts.update(true)
  assert.equal(mesh.count, 1)
  contacts.dispose()
})
