import test from 'node:test'
import assert from 'node:assert/strict'
import { furnish, roomPresets, validate } from '../dist/index.js'
import { passages } from '../dist/edit.js'
import { walk } from '../bin/walk.mjs'

const blank = () => ({
  version: 1,
  units: 'm',
  height: 2.8,
  style: 'residence',
  rooms: [
    { id: 'room', at: [-3, -2], size: [6, 5] },
    { id: 'set-1', at: [3, 0], size: [2, 2.2] },
  ],
  doors: [{ id: 'exit', at: [3, 1.3], width: 1, between: ['room', 'set-1'] }],
  windows: [{ id: 'set-2', offset: 2, width: 2, side: 'north', height: 1.75, sill: 0.5, room: 'room' }],
  objects: [{ id: 'old', at: [3.6, 0.24], type: 'table', size: [0.8, 0.4, 0.34] }],
  props: [{ id: 'old-mug', at: [3.55, 0.24], size: [0.1, 0.1, 0.1], y: 0.4, kind: 'mug' }],
  spawn: { at: [0, 1.5], yaw: 0 },
})

for (const role of roomPresets)
  test(
    'furnish ' + role + ': repeatable, reversible, walkable and independent of existing measurements',
    async () => {
      const p = blank(),
        before = structuredClone(p)
      const result = furnish(p, 'room', role)
      assert.ok(result.objects.length >= 2)
      assert.deepEqual(result, furnish(p, 'room', role))
      assert.deepEqual(validate(result.plan), [])
      assert.equal(passages(result.plan), '')
      assert.deepEqual(result.plan.objects[0], p.objects[0])
      assert.deepEqual(result.plan.props[0], p.props[0])
      assert.deepEqual(result.plan.spawn, p.spawn)
      assert.deepEqual(result.plan.doors, p.doors)
      assert.deepEqual(result.plan.rooms, p.rooms)
      assert.deepEqual(result.plan.windows, p.windows)
      const report = await walk(result.plan)
      assert.deepEqual(report.issues, [])
      result.plan.rooms[0].size[0] = 1
      assert.deepEqual(p, before)
    },
  )

test('tiny rooms, unknown rooms and inherited keys are refused without side effects', () => {
  const p = blank()
  assert.throws(() => furnish(p, 'set-1', 'living'))
  assert.throws(() => furnish(p, 'missing', 'living'))
  assert.throws(() => furnish(p, 'room', '__proto__'))
  assert.deepEqual(p, blank())
})
