import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Scene } from 'three'
import { compile } from '../dist/world.js'
import { Library } from '../dist/collection-mesh.js'
import { cabinetry, tables } from '../dist/collection-fixtures.js'
import { release } from '../dist/scene.js'

function furnish(t, id, occupied = false) {
  const plan = JSON.parse(readFileSync(new URL('../examples/residence.json', import.meta.url)))
  const world = compile(plan)
  const item = plan.objects.find((o) => o.id === id)
  if (occupied) {
    const bottle = world.props.find((p) => p.id === 'glass')
    bottle.x = item.at[0] - 0.075
    bottle.z = item.at[1] + 0.222
  }
  const scene = new Scene()
  t.after(() => release(scene))
  const lib = new Library(world)
  const b = lib.batch(scene, item)
  if (id === 'island') tables(b)
  else cabinetry(b)
  const meshes = b.build()
  const finishes = [...lib.materials.keys()].map((key) => key.split('/')[0]).sort()
  return { b, meshes, finishes }
}

test('sink shelves, cookbooks, fronts and boards use the original seven finishes', (t) => {
  const { b, meshes, finishes } = furnish(t, 'basin')
  assert.deepEqual(finishes, ['brass', 'ceramic', 'leaf', 'oak', 'steel', 'stone', 'walnut'])
  const pos = meshes.get('walnut').geometry.getAttribute('position')
  let boards = 0
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i)
    assert.ok(y <= b.lib.world.plan.height)
    if (y <= b.h || y >= b.h + 0.59 || x < b.w / 4) continue
    assert.ok(z > 0.068 - b.o.at[1] && z < b.d / 2)
    assert.ok(x < b.w / 2)
    boards++
  }
  assert.ok(boards > 0)
})

test('the citrus board stays clear of the portable bottle and is omitted on an occupied counter', (t) => {
  for (const occupied of [false, true]) {
    const { meshes, finishes, b } = furnish(t, 'island', occupied)
    assert.deepEqual(finishes, ['brass', 'ceramic', 'leaf', 'marble', 'walnut'])
    const top = meshes.get('walnut').geometry.boundingBox.max.y
    assert.equal(top > b.h + 0.01, !occupied)
    const bottle = b.lib.world.props.find((p) => p.id === 'glass')
    const citrus = b.parent.children
      .find((c) => c.isGroup)
      .children.find((c) => c.userData.surface === 'leaf')
    const bounds = citrus.geometry.boundingBox
    assert.ok(bounds.max.x < bottle.x - b.o.at[0] - bottle.size[0] / 2)
    assert.ok(bounds.max.z < b.d / 2 && bounds.min.x > -b.w / 2)
  }
})
