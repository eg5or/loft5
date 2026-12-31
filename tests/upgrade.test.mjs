import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readPlan, validate, compile } from '../dist/index.js'
import { restore, snapshot } from '../dist/storage.js'

// Generated with the 0.8.0 engine. Recreating the data with today's snapshot
// function would hide incompatible changes to the old shape fingerprints.
const { plan, save } = JSON.parse(readFileSync(new URL('./fixtures/upgrade-0.8.json', import.meta.url)))
test('0.8.0 project and saved state migrate without a change of identity', () => {
  const loaded = readPlan(JSON.stringify(plan))
  assert.deepEqual(validate(loaded), [])
  const w = compile(loaded)
  assert.equal(w.lamps.get('lamp'), true)
  assert.equal(restore(w, save), true)
  assert.equal(w.lamps.get('lamp'), false)
  const upgraded = snapshot(w)
  assert.equal(upgraded.version, 2)
  assert.deepEqual(upgraded.props, save.props)
  const next = compile(readPlan(JSON.stringify(plan)))
  assert.equal(restore(next, upgraded), true)
  assert.deepEqual(snapshot(next).props, save.props)
  assert.equal(next.lamps.get('lamp'), false)
})
test('unrelated projects and future save versions cannot overwrite an existing layout', () => {
  const w = compile({ ...structuredClone(plan), id: 'unrelated' })
  const original = snapshot(w)
  assert.equal(restore(w, save), false)
  assert.equal(restore(w, { ...save, version: 99 }), false)
  assert.deepEqual(snapshot(w), original)
})
