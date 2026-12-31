import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readUtilities } from '../dist/utilities.js'

const plan = {
  id: 'fixture',
  height: 3,
  rooms: [
    { at: [-1, 0], size: [1, 3] },
    {
      at: [0, 0],
      size: [2, 3],
      outline: [
        [0, 0],
        [2, 0],
        [2, 3],
        [1, 3],
        [1, 2],
        [0, 2],
      ],
    },
  ],
}
const route = {
  id: 'one',
  kind: 'electric',
  label: 'Line',
  source: 'Test fixture',
  measured: true,
  precision: 0.02,
  height: 2.5,
  points: [
    [-1, 0],
    [0, 1],
    [1, 2],
    [2, 3],
  ],
}
const data = { version: 1, units: 'm', planId: plan.id, routes: [route] }
const read = (patch) => readUtilities(plan, { ...data, routes: [{ ...route, ...patch }] })

test('utility maps own their data, accept shared edges and strip unrelated keys', () => {
  const { height, ...under } = route
  const map = readUtilities(plan, {
    ...data,
    routes: [
      { ...route, unknown: true },
      { ...under, id: 'two', kind: 'water', depth: 0.1 },
      { ...route, id: 'three', kind: 'ventilation', height: 3 },
    ],
  })
  assert.deepEqual(map.routes[0], route)
  assert.equal(map.routes[1].depth, 0.1)
  assert.equal(map.routes[2].height, 3)
  map.routes[0].points[0][0] = 100
  assert.equal(route.points[0][0], -1)
  assert.equal(
    read({
      height: 0,
      points: [
        [0, 0],
        [0, 3],
      ],
    }).routes[0].height,
    0,
  )
})

test('import requires the right plan, metres, confirmed measurement, source and uncertainty', () => {
  for (const patch of [
    { version: 2 },
    { units: 'mm' },
    { planId: 'other' },
    { routes: [] },
    { routes: [route, route] },
    { routes: [null] },
    { routes: Array(129).fill(route) },
  ])
    assert.throws(() => readUtilities(plan, { ...data, ...patch }))
  for (const patch of [
    { id: '' },
    { label: ' ' },
    { kind: 'phone' },
    { measured: false },
    { measured: 'true' },
    { measured: undefined },
    { source: '   ' },
    { source: undefined },
    { precision: undefined },
    { precision: 0 },
    { precision: -1 },
    { precision: Infinity },
    { precision: '0.1' },
    { height: undefined },
    { height: NaN },
    { height: -1 },
    { height: 4 },
    { depth: 0.3 },
    { height: undefined, depth: 0 },
    { height: undefined, depth: 4 },
  ])
    assert.throws(() => read(patch))
})

test('utility segments cannot cross gaps or a concave cutout between valid points', () => {
  for (const points of [
    [],
    [[0, 0]],
    [
      [0, 0],
      [0, 0],
    ],
    [
      [0, 0],
      [1, 2, 3],
    ],
    [
      [0, 0],
      [NaN, 1],
    ],
    [
      [0, 0],
      [0, '1'],
    ],
    [
      [0, 0],
      [0.5, 2.1],
    ],
    [
      [-0.1, 2.5],
      [1.5, 2.5],
    ],
    [
      [0.1, 1.99],
      [1.01, 2.5],
    ],
    Array(4097).fill([0, 0]),
  ])
    assert.throws(() => read({ points }), /points/)
  const split = { ...plan, rooms: [{ at: [-1, 0], size: [0.999, 3] }, plan.rooms[1]] }
  assert.throws(() => readUtilities(split, data), /segment/)
})
