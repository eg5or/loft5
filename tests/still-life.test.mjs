import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Group, PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three'
import { compile } from '../dist/world.js'
import { Library } from '../dist/collection-mesh.js'
import { cabinet, cabinetry, tables } from '../dist/collection-fixtures.js'
import { posFree } from '../dist/still-life.js'
import { offset, propBox } from '../dist/furniture.js'
import { overlap } from '../dist/layout.js'
import { release } from '../dist/scene.js'

function furnish(t, world, o) {
  const parent = new Scene()
  const lib = new Library(world)
  const b = lib.batch(parent, o)
  t.after(() => release(parent))
  if (o.type === 'cabinet') {
    parent.add(new Group())
    cabinet(b)
  } else if (o.type === 'table') tables(b)
  else cabinetry(b)
  b.build()
  const patches = parent.userData.stillLife ?? []
  const details = patches.filter((p) => !p.fixture)
  const group = parent.getObjectByName('loft5/still-life')
  return { b, group, patches, details }
}

for (const name of ['residence', 'atelier']) {
  test(name + ' still lifes stay on the support, clear the movable props and use one close draw each', (t) => {
    const plan = JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url)))
    const world = compile(plan)
    const camera = new PerspectiveCamera()
    const kinds = new Set()
    for (const o of plan.objects) {
      if (!['table', 'cabinet'].includes(o.type) && o.asset !== 'bath.vanity') continue
      const { b, group, patches, details } = furnish(t, world, o)
      assert.ok(group, o.id)
      assert.equal(group.children.length, 1)
      const mesh = group.children[0]
      assert.ok(mesh.geometry.index.count / 3 < 2600)
      assert.equal(mesh.castShadow, false)
      if (o.asset === 'desk.writer') {
        const monitor = patches.find((p) => p.kind === 'monitor')
        const post = b.parent.getObjectByProperty('material', b.lib.material('steel', o.wear))
        assert.ok(post.geometry.boundingBox.max.z < monitor.z, 'stand protrudes through the display')
      }
      const pos = mesh.geometry.attributes.position
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
        assert.ok(y >= b.h - 1e-6 && y < b.h + 0.21)
        assert.ok(details.some((p) => Math.abs(x - p.x) <= p.width / 2 + 1e-6 &&
          Math.abs(z - p.z) <= p.depth / 2 + 1e-6), o.id)
        if (o.asset === 'table.pedestal') assert.ok(Math.hypot(x, z) < b.w / 2)
      }
      for (const p of details) {
        kinds.add(p.kind)
        assert.ok(Math.abs(p.x) + p.width / 2 < b.w / 2)
        assert.ok(Math.abs(p.z) + p.depth / 2 < b.d / 2)
        assert.ok(!patches.some((q) => p !== q && overlap(p, q)))
        const [x, z] = offset(o, p.z, p.x)
        const turn = o.yaw === 90 || o.yaw === 270
        const worldBox = { x, z, width: turn ? p.depth : p.width, depth: turn ? p.width : p.depth }
        for (const prop of world.props) {
          const box = propBox(prop)
          if (Math.abs(prop.y - box.height / 2 - b.h - (o.base ?? 0)) < 0.015)
            assert.ok(!overlap(worldBox, box), p.kind + ' blocks ' + prop.kind)
        }
        const ray = new Raycaster(new Vector3(p.x, b.h + 0.5, p.z), new Vector3(0, -1, 0))
        assert.deepEqual(ray.intersectObject(group, true), [])
      }
      for (const distance of [10, 1]) {
        camera.position.set(o.at[0] + distance, 1.6, o.at[1])
        for (const step of b.lib.steps) step(0, camera)
        assert.equal(group.visible, distance === 1)
      }
    }
    for (const kind of ['magazine', 'film', 'pencils', 'memo', 'sketchbook', 'keys', 'biscuits'])
      assert.ok(kinds.has(kind), kind)
    if (name === 'atelier') assert.ok(kinds.has('setting'))
  })
}

test('rotated, elevated surfaces use the correct axes and honour the current pose of a loose object', (t) => {
  const plan = JSON.parse(readFileSync(new URL('../examples/residence.json', import.meta.url)))
  const world = compile(plan)
  const prop = world.props.find((p) => p.kind === 'camera')
  const o = { id: 'raised', type: 'table', asset: 'desk.writer', at: [3, 3], size: [1.9, 0.75, 0.8], base: 0.3, yaw: 90 }
  const { b } = furnish(t, world, o)
  prop.size = [0.06, 0.1, 0.24]
  prop.y = 1.1
  ;[prop.x, prop.z] = offset(o, 0, 0.57)
  assert.equal(posFree(b, 0.29, 0, 0.2, 0.04), false)
  prop.rotation = [0, Math.SQRT1_2, 0, Math.SQRT1_2]
  assert.equal(posFree(b, 0.29, 0, 0.2, 0.04), true)
  prop.y = 0.8
  assert.equal(posFree(b, 0.57, 0, 0.05), true)
})

test('fixed seeds repeat, low clutter and occupied tops do not create an empty detail layer', (t) => {
  const plan = JSON.parse(readFileSync(new URL('../examples/atelier.json', import.meta.url)))
  const world = compile(plan)
  const o = plan.objects.find((o) => o.asset === 'desk.writer')
  const sample = () => furnish(t, world, o)
  const positions = () => sample().group.children[0].geometry.attributes.position.array
  const first = positions()
  assert.deepEqual(positions(), first)
  world.plan.seed++
  assert.notDeepEqual(positions(), first)
  world.plan.clutter = 0
  assert.equal(sample().group, undefined)
  world.plan.clutter = 1
  const block = world.props[0]
  block.size = [o.size[0], 0.1, o.size[2]]
  block.x = o.at[0]
  block.z = o.at[1]
  block.y = o.size[1] + 0.05
  assert.equal(sample().group, undefined)
})
