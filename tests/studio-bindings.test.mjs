import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTwinBridge } from '../bin/twin-bridge.mjs'
import { DigitalTwin } from '../dist/twin.js'
import { projectHistory } from '../dist/edit.js'
import { bindingKind, studioBindings } from '../examples/studio-bindings.mjs'

const lamp = { id: 'desk', type: 'lamp', size: [0.2, 1, 0.2], at: [1, 1] }
const unit = (id, x) => ({ ...lamp, id, type: 'box', asset: 'appliance.' + id, at: [x, 1] })
const plan = {
  version: 1,
  units: 'm',
  height: 3,
  spawn: { at: [1, 2], yaw: 0 },
  rooms: [{ id: 'main', at: [0, 0], size: [8, 4] }],
  doors: [],
  objects: [
    lamp,
    unit('speaker', 2),
    unit('tv', 3),
    unit('fan', 4),
    unit('printer', 5),
    { ...lamp, id: 'other', at: [6, 1] },
  ],
}

test('Studio exports a standalone read-only allowlist accepted by the bridge', () => {
  const history = projectHistory(plan)
  const local = studioBindings(history)
  assert.throws(() => local.snapshot())
  const entries = [
    ['desk', 'light.desk_1', 'light'],
    ['tv', 'media_player.room', 'tv'],
    ['speaker', 'media_player.sound', 'speaker'],
    ['fan', 'switch.office', 'fan'],
  ]
  for (const [id, entityId, kind] of entries) {
    assert.equal(bindingKind(plan.objects.find((o) => o.id === id)), kind)
    local.assign(id, entityId)
  }
  assert.deepEqual(history.plan, plan)
  assert.equal(history.index, 0)
  const exported = local.snapshot()
  assert.deepEqual(exported, {
    bindings: entries.map(([id, entityId]) => ({ id, entityId, control: false })),
  })
  const twin = new DigitalTwin(entries.map(([id, , kind]) => ({ id, room: 'main', kind })))
  const bridge = createTwinBridge(twin, {
    ...exported,
    baseUrl: 'https://fake.invalid',
    fetch: () => assert.fail('offline only'),
  })
  assert.equal(bridge.running, false)
  assert.equal(bridge.enableControl(), false)
  exported.bindings[0].entityId = 'light.changed'
  assert.equal(local.get('desk'), 'light.desk_1')
  local.assign('fan', 'fan.office')
  assert.equal(local.size, 4)
  local.remove('desk')
  local.assign('other', 'light.desk_1')
  local.clear()
  assert.equal(local.size, 0)
})

test('Studio rejects incompatible, malformed, duplicate or unbounded mappings without losing valid entries', () => {
  const local = studioBindings(projectHistory(plan))
  local.assign('desk', 'light.one')
  local.assign('other', 'light.two')
  for (const bad of [
    'media_player.one',
    'switch.one',
    'light.one',
    'light.',
    'light.a.b',
    'light.a/b',
    'light.*',
    'light.UPPER',
    'light._',
    'light.a__b',
    'light.a_',
    'light.a ',
    'light.' + 'x'.repeat(201),
    null,
  ])
    assert.throws(() => local.assign('other', bad))
  for (const id of ['absent', 'printer', 'speaker']) assert.throws(() => local.assign(id, 'light.three'))
  assert.equal(local.get('other'), 'light.two')
  assert.equal(bindingKind({ ...lamp, id: '@environment' }), undefined)
  const large = studioBindings({
    plan: { objects: Array.from({ length: 129 }, (_, i) => ({ ...lamp, id: 'l' + i })) },
  })
  for (let i = 0; i < 128; i++) large.assign('l' + i, 'light.test_' + i)
  assert.throws(() => large.assign('l128', 'light.overflow'))
  large.assign('l0', 'light.updated')
  assert.equal(large.size, 128)
})

test('Studio drops bindings across deletion, reused ID, direct history jumps and project boundaries', () => {
  const h = projectHistory(plan)
  const local = studioBindings(h)
  const change = (fn, load = false) => {
    h.commit('edit', fn)
    local.edited(load)
  }
  local.assign('desk', 'light.first')
  change((p) => {
    p.objects[0].on = false
  })
  local.go(0)
  local.go(1)
  assert.equal(local.get('desk'), 'light.first')
  change((p) => p.objects.shift())
  assert.equal(local.size, 0)
  change((p) => p.objects.push({ ...lamp }))
  local.assign('desk', 'light.reused')
  local.go(0)
  assert.equal(local.size, 0)
  local.assign('desk', 'light.first')
  local.go(3)
  assert.equal(local.size, 0)
  local.assign('tv', 'media_player.first')
  change((p) => {
    p.seed = 13
  }, true)
  assert.equal(local.size, 0)
  change((p) => {
    p.seed = 14
  })
  local.assign('tv', 'media_player.second')
  local.go(1)
  assert.equal(local.size, 0)
  local.assign('tv', 'media_player.third')
  local.go(5)
  assert.equal(local.size, 0)
  local.assign('tv', 'media_player.fourth')
  change((p) => {
    p.objects.find((o) => o.id === 'tv').asset = 'appliance.speaker'
  })
  assert.equal(local.size, 0)
  local.assign('tv', 'media_player.fifth')
  change(() => {}, true)
  assert.equal(local.size, 0)
})
