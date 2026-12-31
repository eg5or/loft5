import test from 'node:test'
import assert from 'node:assert/strict'
import { compile } from '../dist/world.js'
import { bakeZone } from '../dist/effects-bake.js'
import { contactPatch } from '../dist/effects-contact.js'
import { loose } from '../dist/furniture.js'

const plan = {
  version: 1,
  units: 'm',
  height: 5.5,
  spawn: { at: [1, 3], yaw: 0 },
  rooms: [{ id: 'one', at: [0, 0], size: [8, 6] }],
  doors: [],
  architecture: { decks: [{ at: [5, 3], size: [4, 4], top: 2.7 }] },
  objects: [{ type: 'table', id: 'upper', at: [5, 3], size: [1.6, 0.75, 1], base: 2.7 }],
}

test('ground contact atlas ignores a table on the mezzanine', () => {
  const tile = objects => bakeZone(plan.rooms[0], objects, [], 16).texture
  const bare = tile([])
  const upstairs = tile(plan.objects)
  const downstairs = tile([{ ...plan.objects[0], base: 0 }])
  assert.deepEqual(upstairs.image.data, bare.image.data)
  assert.notDeepEqual(downstairs.image.data, bare.image.data)
  for (const t of [bare, upstairs, downstairs]) t.dispose()
})

test('shadows follow deck and elevated tabletop edges independently of the viewer', () => {
  const world = compile(plan)
  const shadow = (x, y) => contactPatch(world, loose({
    id: 'mug', kind: 'mug', at: [x, 3], y, size: [0.1, 0.14, 0.1],
  }))
  const table = shadow(5.74, 3.45)
  assert.ok(Math.abs(table.y - 3.4513) < 1e-6)
  assert.equal(table.x1, 5.8)
  const deck = shadow(3.06, 2.7)
  assert.ok(Math.abs(deck.y - 2.7013) < 1e-6)
  assert.equal(deck.x0, 3)
  world.player.y = 2.7
  assert.equal(shadow(5.74, 0).y, 0.0013)
  assert.equal(shadow(5.74, 0.75), undefined)
})
