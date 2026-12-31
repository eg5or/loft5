import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { snap, editItem, passages, projectHistory } from '../dist/edit.js'
import { materials, finish, validate } from '../dist/index.js'
const read = (k) => JSON.parse(readFileSync('examples/' + k + '.json', 'utf8'))
test('Studio edit atomically moves the cup, supports undo and invalidates redo on a branch', () => {
  const p = read('courtyard'),
    h = projectHistory(p)
  h.commit('move', (p) => editItem(p, 'table', { at: [2.13, 2.38] }))
  assert.deepEqual(h.plan.props[0].at, [2.31, 2.41])
  assert.throws(() => h.commit('overlap', (p) => editItem(p, 'table', { at: [2.25, 0.78] })), /seat/)
  assert.equal(h.index, 1)
  h.go(0)
  assert.deepEqual(h.plan, p)
  h.go(1)
  assert.equal(h.plan.objects[3].at[0], 2.13)
  h.go(0)
  h.commit('wear', (p) => editItem(p, 'table', { wear: 0.3 }))
  assert.deepEqual(h.names, ['Открытие проекта', 'wear'])
  assert.equal(h.plan.objects[3].wear, 0.3)
  assert.deepEqual(snap(p.rooms[0], p.objects[3], [0.77, 2.48]), [0.775, 2.5])
})
test('Studio checks room access and door clearance', () => {
  for (const k of ['residence', 'courtyard']) assert.equal(passages(read(k)), '')
  const p = read('courtyard')
  p.doors = []
  assert.match(passages(p), /nook/)
})
test('procedural materials have legal units, bounded wear, deterministic presets and validation', () => {
  assert.equal(materials.length, 90)
  assert.equal(new Set(materials.map((m) => m.key)).size, 90)
  for (const row of materials) {
    const m = finish(row.key, 10)
    assert.ok(m.userData.finish.period > 0 && m.userData.finish.wear === 1)
    assert.equal(m.color.getHexString(), row.color.slice(1))
    assert.ok(m.roughness <= 1 && m.roughness > 0)
    m.dispose()
  }
  const p = read('courtyard')
  p.objects[0].material = 'external'
  assert.ok(validate(p).some((x) => x.path.endsWith('.material')))
})

test('Studio undo returns to the preceding lighting, redo changes it even with identical geometry', () => {
  const p = read('studio')
  const h = projectHistory(p, { hour: 8, weather: 'clear' })
  h.commit('rain', () => {}, { hour: 19.25, weather: 'rain' })
  h.commit('move', (p) => (p.spawn.yaw += 2))
  assert.equal(h.index, 2)
  h.go(0)
  assert.equal(h.start.hour, 8)
  h.go(2)
  assert.deepEqual(h.start, { hour: 19.25, weather: 'rain' })
  h.start.hour = 0
  assert.equal(h.start.hour, 19.25)
})
