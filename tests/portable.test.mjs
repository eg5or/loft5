import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { asPlayer, readPlan, portablePlan, readWalk } from '../dist/portable.js'
import { compile, validate } from '../dist/index.js'
const plan = (name) => readPlan(readFileSync('examples/' + name + '.json', 'utf8'))
const shell = readFileSync('dist/player.html', 'utf8')
test('HTML can be re-opened as data without running scripts or moving personal source media', () => {
  const p = plan('atelier')
  const token = 'user-identifier-marker'
  p.spawn.note = token
  p.id = token
  p.rooms[0].owner = token
  p.doors[0].id = token + '1'
  p.windows[0].id = token + '2'
  p.objects[1].asset = token
  const note = p.props.find((o) => o.kind === 'book')
  note.components.Readable = { text: '</script><img src="local">' + token }
  const original = structuredClone(p)
  const anonymous = portablePlan(p)
  const html = asPlayer(shell, anonymous, 22.5, 'rain')
  assert.ok(!html.includes(token))
  assert.ok(!html.includes('<img src="local">'))
  assert.match(html, /"hour":22.5,"weather":"rain"/)
  assert.deepEqual(readPlan(html), anonymous)
  assert.deepEqual(p, original)
  assert.equal(anonymous.rooms.length, p.rooms.length)
  assert.deepEqual(
    anonymous.rooms.map((r) => r.size),
    p.rooms.map((r) => r.size),
  )
  assert.equal(anonymous.props.find((o) => o.kind === 'book').components.Readable, true)
  assert.equal(
    anonymous.props.find((o) => o.kind === 'mug').components.LiquidContainer.capacityML,
    p.props.find((o) => o.kind === 'mug').components.LiquidContainer.capacityML,
  )
  assert.equal(anonymous.objects[1].asset, undefined)
  assert.deepEqual(validate(anonymous), [])
  const raw = asPlayer(shell, p)
  assert.equal(raw.includes('</script><img src='), false)
  assert.deepEqual(readPlan(raw), p)
})
test('every template exports a portable walk with valid door references', () => {
  for (const key of ['atelier', 'residence', 'studio', 'apartment', 'courtyard', 'reading']) {
    const source = plan(key),
      p = portablePlan(source)
    assert.deepEqual(validate(p), [], key)
    assert.equal(compile(p).doors.length, source.doors.length)
    assert.equal(p.id, undefined)
    assert.equal(p.props?.length, source.props?.length)
    assert.equal(p.objects.length, source.objects.length)
  }
  assert.throws(() => readPlan('<!doctype html><script>window.p={}</script>'), /LOFT5/)
  assert.throws(() => asPlayer('missing', plan('studio')), /Missing/)
})

test('re-opening a walk imports only validated lighting and weather, never executable content', () => {
  const p = plan('studio')
  const html = asPlayer(shell, p, 21.5, 'rain')
  assert.deepEqual(readWalk(html), { plan: p, start: { hour: 21.5, weather: 'rain' } })
  for (const payload of [
    'null',
    '{',
    '{"hour":1,"weather":"other"}',
    '{"hour":-1,"weather":"clear"}',
    '{"weather":"rain"}',
  ]) {
    const value = readWalk(html.replace('{"hour":21.5,"weather":"rain"}', payload))
    assert.deepEqual(value.plan, p)
    assert.equal(value.start, undefined)
  }
  assert.deepEqual(readWalk(JSON.stringify(p)), { plan: p })
})
