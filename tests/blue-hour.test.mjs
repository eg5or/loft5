import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, Vector3, PerspectiveCamera } from 'three'
import { compile } from '../dist/index.js'
import { skyAt } from '../dist/effects-weather.js'
import { buildScene, release } from '../dist/scene.js'
import { makeProp } from '../dist/models.js'

test('the afterglow separates cool skylight from the setting sun', () => {
  for (const weather of ['clear', 'rain', 'snow']) {
    const dusk = skyAt(18.5, weather)
    assert.equal(dusk.beam, 0)
    assert.ok(dusk.sky.b > dusk.sky.r * 1.5)
    assert.ok(dusk.sky.b > skyAt(22, weather).sky.b)
    assert.ok(skyAt(15.5, weather).sky.b > dusk.sky.b)
  }
})

test('camera hardware and binding share draws without moving the base or grip', () => {
  for (const scene of ['residence', 'atelier']) {
    const plan = JSON.parse(readFileSync(new URL('../examples/' + scene + '.json', import.meta.url)))
    const items = plan.props.filter((p) => ['camera', 'book'].includes(p.kind))
    assert.ok(items.length)
    for (const p of items) {
      const group = makeProp(p)
      try {
        assert.equal(group.userData.loftId, p.id)
        assert.equal(group.children.length, 2)
        const box = new Box3().setFromObject(group)
        assert.ok(Math.abs(box.min.y + p.size[1] / 2) < 0.00001)
        const size = box.getSize(new Vector3()).toArray()
        size.forEach((v, i) => assert.ok(v <= p.size[i] + 0.004 && v > p.size[i] * 0.95, p.id + ' ' + size))
        for (const mesh of group.children) {
          const { position, color } = mesh.geometry.attributes
          assert.equal(color.count, position.count)
          assert.ok(position.array.every(Number.isFinite))
        }
      } finally {
        release(group)
      }
    }
  }
})

test('reading light follows the room switch and a moved coffee table', (t) => {
  const plan = JSON.parse(readFileSync(new URL('../examples/residence.json', import.meta.url)))
  const w = compile(plan)
  const { scene, animate, sync } = buildScene(w)
  t.after(() => release(scene))
  const lamp = scene.getObjectByName('loft5/reading')
  assert.equal(lamp.parent.name, 'coffee')
  const start = lamp.getWorldPosition(new Vector3())
  const cam = new PerspectiveCamera()
  const source = plan.objects.find((o) => o.type === 'lamp')
  for (const on of [true, false, true]) {
    w.lamps.set(source.id, on)
    sync()
    animate(0.016, cam)
    assert.equal(lamp.intensity > 0, on)
  }
  assert.ok(w.relocate('coffee', 2.24, 2.41))
  sync()
  const delta = lamp.getWorldPosition(new Vector3()).sub(start)
  assert.ok(delta.distanceTo(new Vector3(0.11, 0, 0.15)) < 1e-5)
})
