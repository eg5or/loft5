import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { addProp, placeProp, propSpecs } from '../dist/edit-props.js'
import { editItem, projectHistory } from '../dist/edit.js'
import { compile } from '../dist/world.js'
import { inside } from '../dist/layout.js'

const read = (file) => JSON.parse(readFileSync('examples/' + file + '.json', 'utf8'))

test('Studio inserts all six interactive presets into an empty imported room without depending on its style', () => {
  const plan = read('courtyard')
  delete plan.style
  delete plan.props
  plan.objects = []
  const room = plan.rooms[0]
  for (const spec of propSpecs) {
    const before = structuredClone(plan)
    const p = addProp(plan, spec.kind, spec.kind, room)
    assert.deepEqual(plan, before)
    assert.equal(p.y, 0)
    assert.ok(inside(p.at, room))
    assert.ok(!('name' in p))
    ;(plan.props ??= []).push(p)
  }
  const w = compile(plan)
  assert.equal(w.props.length, 6)
  assert.equal(w.devices.things.get('mug').amount, 240)
  assert.equal(w.devices.things.get('bottle').sealed, true)
  assert.ok(w.props.find((q) => q.kind === 'camera').components.Powered)
  assert.ok(w.props.find((q) => q.kind === 'box').components.Flammable)
  assert.ok(w.props.find((q) => q.kind === 'book').components.Readable)
  plan.props[0].size[0] = 0.9
  plan.props[0].components.LiquidContainer = false
  const another = addProp(plan, 'mug', 'another', room)
  assert.equal(another.size[0], 0.132)
  assert.equal(another.components.LiquidContainer, true)
})

test('dragging a prop snaps to centimetres, preserves exact support height, ignores itself and checks other props', () => {
  const plan = read('courtyard')
  const prop = plan.props[0]
  const before = structuredClone(plan)
  const moved = placeProp(plan, prop, [2.414, 2.5059])
  assert.deepEqual(moved.at, prop.at)
  moved.components.LiquidContainer.volumeML = 3
  assert.deepEqual(plan, before)
  assert.throws(() => placeProp(plan, prop, plan.props[1].at), /свободное место/)
  for (const at of [[2.93, 2.48], [5.39, 2.4], [0.42, 0.63], [5.24, 4.06], [0, 0], plan.spawn.at])
    assert.throws(() => placeProp(plan, prop, at), /свободное место/)
  assert.equal(placeProp(plan, prop, [3, 3]).y, 0)
  assert.equal(placeProp(plan, prop, [1.07, 4.74]).y, 0.82)
  const home = read('residence')
  const another = addProp(
    home,
    'bottle',
    'sample',
    home.rooms.find((room) => inside([2.03, 2.43], room)),
    'coffee',
  )
  assert.equal(another.y, 0.354)
  compile({ ...home, props: [...home.props, another] })
})

test('primary support, occupied fallback, rotated surface and room boundary are respected', () => {
  const p = read('courtyard')
  const room = p.rooms[0]
  const chest = p.objects.find((o) => o.id === 'chest')
  const a = addProp(p, 'book', 'one', room, chest.id)
  assert.equal(a.y, chest.size[1])
  chest.size = [0.2, 0.82, 0.32]
  p.props.push(a)
  assert.equal(addProp(p, 'book', 'two', room, chest.id).y, 0.42)
  assert.equal(addProp(p, 'mug', 'floor', p.rooms[1], chest.id).y, 0)
  assert.throws(() => addProp(p, 'book', 'one', room), /имя/)
  assert.throws(() => addProp(p, 'book', 'west', room), /имя/)
  p.props.pop()
  chest.yaw = 90
  assert.equal(addProp(p, 'book', 'two', room, chest.id).y, 0.42)
  compile(p)
})

test('round tabletop corners and missing headroom cannot support a candle', () => {
  const p = read('courtyard')
  const desk = p.objects.find((o) => o.id === 'table')
  desk.asset = 'table.pedestal'
  desk.size = [0.45, 0.57, 0.45]
  p.props = []
  const prop = addProp(p, 'box', 'candle', p.rooms[0], desk.id)
  assert.equal(prop.y, 0.57)
  assert.throws(() => placeProp(p, prop, [desk.at[0] + 0.16, desk.at[1] + 0.16]))
  desk.size[1] = p.height - 0.09
  assert.throws(() => placeProp(p, prop, desk.at))
})

test('new objects follow furniture through editor history in both showcase interiors', () => {
  for (const key of ['residence', 'atelier']) {
    const initial = read(key)
    const history = projectHistory(initial)
    const desk = initial.objects.find((o) => o.asset === 'desk.writer')
    history.commit('camera', (p) =>
      p.props.push(
        addProp(
          p,
          'camera',
          'camera-added',
          p.rooms.find((r) => inside(desk.at, r)),
          desk.id,
        ),
      ),
    )
    assert.equal(history.plan.props.at(-1).y, desk.size[1])
    history.commit('height', (p) => editItem(p, desk.id, { size: [desk.size[0], 0.8, desk.size[2]] }))
    assert.equal(history.plan.props.at(-1).y, 0.8)
    compile(history.plan)
    history.go(0)
    assert.deepEqual(history.plan, initial)
  }
})

test('auto-placement uses narrow free margins and fails without moving to a different room', () => {
  const p = read('courtyard')
  const room = p.rooms[0]
  p.objects = [{ id: 'surface', type: 'table', at: [2, 2], size: [0.448, 0.738, 0.18] }]
  p.props = [{ id: 'parcel', kind: 'crate', size: [0.296, 0.12, 0.18], at: [1.93, 2], y: 0.738 }]
  const mug = addProp(p, 'mug', 'cup', room)
  assert.deepEqual(mug.at, [2.15, 2])
  assert.equal(mug.y, 0.738)
  compile({ ...p, props: [...p.props, mug] })
  p.objects = [{ id: 'full', type: 'sofa', at: [2.8, 2.55], size: [5.5, 0.85, 5] }]
  p.props = []
  p.spawn.at = [7, 2]
  compile(p)
  assert.throws(() => addProp(p, 'mug', 'cup', room), /Нет свободного места/)
})
