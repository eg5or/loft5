import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compile } from '../dist/world.js'
import { renderScale } from '../dist/motion.js'
import { portalMask, roomDraw } from '../dist/portals.js'
import { buildScene, release } from '../dist/scene.js'
import { readFileSync } from 'node:fs'

function row(last = 1) {
  return compile({
    version: 1,
    height: 3,
    units: 'm',
    spawn: { at: [11, 1], yaw: 270 },
    rooms: ['a', 'b', 'c'].map((id, i) => ({ at: [4 * i, 0], size: [4, 6], id })),
    doors: [
      { id: 'door1', between: ['a', 'b'], at: [4, last], width: 1, open: true },
      { id: 'door2', between: ['b', 'c'], at: [8, 1], width: 1, open: true },
    ],
    objects: [
      { id: 'desk', type: 'table', at: [2, 1], size: [0.8, 0.8, 0.8] },
      { id: 'stool', type: 'box', at: [5, 5], size: [0.6, 0.6, 0.6] },
      { id: 'floorlamp', type: 'lamp', at: [2, 4], size: [0.5, 1.7, 0.5] },
    ],
  })
}
test('door visibility splits the angle seam, respects elbow paths and retains the eye on both faces', () => {
  const w = row(),
    show = portalMask(w)
  assert.equal(show(11, 1).size, 3)
  assert.equal(show(11, 1).get('a').length, 2)
  assert.equal(portalMask(row(5))(11, 1).has('a'), false)
  w.doors[1].open = false
  assert.ok(show(11, 1).has('a'))
  w.doors[1].progress = 0
  assert.equal(show(11, 1).size, 1)
  assert.equal(show(8, 1).size, 3)
  assert.equal(show(-5, 0), null)
})
test('mask is limited to drawing, skips lights and keeps every caster during shadow refresh', () => {
  const w = row(),
    { scene } = buildScene(w),
    filter = roomDraw(scene, w)
  const chair = scene.getObjectByName('stool'),
    lamp = scene.getObjectByName('floorlamp'),
    desk = scene.getObjectByName('desk')
  const eye = new T.Vector3(11, 1.6, 1)
  filter.begin(eye)
  assert.ok(lamp.visible && desk.visible && !chair.visible)
  filter.end()
  assert.ok(chair.visible)
  desk.visible = false
  filter.begin(eye)
  filter.end()
  assert.ok(!desk.visible)
  desk.visible = true
  const sun = scene.children.find((o) => o.isDirectionalLight)
  sun.castShadow = true
  sun.shadow.needsUpdate = true
  filter.begin(eye)
  assert.equal(filter.count, 0)
  filter.end()
  sun.shadow.needsUpdate = false
  w.doors[1].progress = 0
  w.doors[1].open = false
  filter.begin(eye)
  assert.equal(filter.count, 2)
  filter.end()
  assert.ok(desk.visible)
  release(scene)
})
test('moved dresser and kitchen give room to face a fully extended drawer', () => {
  const w = compile(JSON.parse(readFileSync('examples/residence.json', 'utf8')))
  for (const [id, x, z] of [
    ['spices', 6.04, 2.08],
    ['dresser', 8.55, 1.9],
  ]) {
    w.position.x = x
    w.position.z = z
    assert.equal(w.clear(x, z), true, id)
    assert.equal(w.toggle(id), true, id)
    for (let i = 0; i < 60; i++) w.update(1 / 60)
    assert.equal(w.drawers.find((d) => d.id === id).progress, 1)
    assert.equal(w.clear(x, z), true)
  }
})
test('opt-in 4K honours density, aspect ratio, touch safety and device limits', () => {
  assert.equal(renderScale(3840, 2160, 1, false, 16384, true), 1)
  assert.equal(renderScale(2160, 3840, 1, false, 16384, true), 1)
  assert.equal(renderScale(1920, 1080, 2, false, 16384, true), 2)
  assert.equal(renderScale(3840, 2160, 1, true, 16384, true), 1 / 3)
  assert.equal(renderScale(3840, 2160, 1, false, 16384), 0.5)
  assert.equal(renderScale(3840, 2160, 1, false, 1920, true), 0.5)
})
