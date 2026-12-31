import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DigitalTwin, inTwinZone, runSandbox, sandboxExamples, reviewTwinHistory } from '../dist/twin.js'

const device = (kind, id = kind, room = 'study') => ({ id, kind, room })
const make = (...kinds) => new DigitalTwin(kinds.map((kind) => device(kind)))

test('twin validates each observation before any state changes, owns input and outputs', () => {
  const pos = [0, 1]
  const t = new DigitalTwin([{ ...device('robot'), state: { at: pos } }, device('light')])
  pos[0] = 100
  assert.deepEqual(t.read('robot').at, [0, 1])
  assert.throws(() => {
    t.read('robot').at[1] = 80
  })
  assert.throws(() => {
    t.read('light').on = true
  })
  assert.throws(() => make('climate', 'climate'))
  assert.throws(() => make('anything'))
  assert.throws(() => new DigitalTwin([device('motion')], { route: [[2, NaN]] }))
  for (const patch of [
    null,
    {},
    { on: 1 },
    { on: true, brightness: 101 },
    { brightness: NaN },
    { position: 4 },
    { color: 'rgb()' },
    { constructor: 'bad' },
    JSON.parse('{"__proto__":{}}'),
  ]) {
    assert.equal(t.set('light', patch), false)
  }
  assert.equal(t.read('light').on, false)
  assert.equal(t.timeline().length, 0)
  assert.equal(t.set('light', { on: true, color: '#43FFa9', brightness: 50, kelvin: 4200 }), true)
  assert.equal(t.read('light').watts, 5.5)
  assert.throws(() => {
    t.timeline()[0].patch.on = false
  })
  assert.equal(t.set('missing', { on: true }), false)
  assert.equal(t.environment(-2, 'rain'), false)
  assert.throws(() => t.step(Infinity))
})

test('simulation shades, ventilation, presence and weather affect only the intended climate and light', () => {
  const t = new DigitalTwin([
    ...['climate', 'window', 'presence', 'lux', 'light', 'curtain', 'weather'].map((k) => device(k)),
    device('climate', 'other', 'hall'),
  ])
  t.step(1)
  const day = t.read('lux').lux
  t.set('curtain', { target: 0 })
  t.step(2)
  assert.equal(t.read('curtain').position, 68)
  assert.ok(t.read('lux').lux < day)
  t.step(6)
  assert.equal(t.read('curtain').position, 0)
  t.set('light', { on: true, brightness: 50 })
  t.set('presence', { on: true })
  t.environment(2, 'snow')
  t.step(1200)
  assert.equal(t.read('lux').lux, 160)
  assert.equal(t.read('weather').weather, 'snow')
  assert.ok(t.read('climate').co2 > t.read('other').co2)
  const previous = t.read('climate')
  t.set('window', { on: true })
  t.step(900)
  assert.equal(t.read('window').position, 100)
  assert.ok(t.read('climate').temperature < t.read('other').temperature)
  assert.ok(t.read('climate').co2 < previous.co2)
})

test('sensor sectors respect range, field of view, occlusion and delayed motion clear', () => {
  const zone = {
    at: [0, 0],
    radius: 5,
    yaw: 90,
    fov: 90,
    blockers: [
      [
        [2, -1],
        [2, 1],
      ],
    ],
  }
  const t = new DigitalTwin([
    { ...device('presence'), zone },
    { ...device('motion'), zone },
  ])
  assert.equal(inTwinZone(zone, [1, 0]), true)
  assert.equal(inTwinZone(zone, [3, 0]), false)
  assert.equal(inTwinZone(zone, [2, 3]), false)
  assert.equal(inTwinZone(zone, [8, 3]), false)
  assert.equal(inTwinZone(zone, [4, 3]), true)
  t.observe([1, 0])
  t.step(1)
  t.observe([1, 0])
  t.step(2)
  assert.equal(t.read('presence').on, true)
  assert.equal(t.read('motion').on, false)
  t.observe([1.2, 0])
  t.observe(null)
  assert.equal(t.read('presence').on, false)
  assert.equal(t.read('motion').on, true)
  t.step(18)
  assert.equal(t.timeline().at(-1).time, 6)
})

test('robot follows and retraces a supplied route, pauses and returns to dock. Washer stops independently', () => {
  const t = new DigitalTwin([device('robot'), device('washer')], {
    route: [
      [0, 0],
      [0, 0],
      [1, 0],
      [1, 1],
    ],
  })
  t.set('washer', { on: true, remaining: 8 })
  t.set('robot', { on: true })
  t.step(4)
  const p = t.read('robot').at
  assert.equal(p[0], 1)
  assert.ok(Math.abs(p[1] - 0.36) < 1e-8)
  t.set('robot', { on: false })
  t.step(4)
  assert.deepEqual(t.read('robot').at, p)
  assert.equal(t.read('washer').on, false)
  assert.equal(t.read('washer').watts, 0)
  t.set('robot', { on: true })
  t.step(15)
  assert.deepEqual(t.read('robot').at, [0, 0])
  assert.equal(t.read('robot').on, false)
  t.seek(4)
  assert.deepEqual(t.read('robot').at, p)
  assert.equal(t.read('washer').remaining, 4)
  assert.equal(t.set('washer', { on: true }), false)
  t.step(3)
  assert.equal(t.seconds, 4)
  t.resume()
  assert.equal(t.seconds, 23)
})

test('replay crosses time and event checkpoints with a bounded journal', () => {
  const t = make('curtain', 'light')
  t.step(303)
  t.set('curtain', { target: 0 })
  t.step(3)
  t.environment(22, 'rain')
  for (let i = 0; i < 130; i++) t.set('light', { brightness: i % 100 })
  t.step(400)
  t.seek(305)
  assert.equal(t.read('curtain').position, 68)
  assert.equal(t.weather, 'clear')
  t.seek(306)
  assert.equal(t.read('light').brightness, 29)
  assert.equal(t.weather, 'rain')
  t.resume()
  t.step(86400)
  t.step(86400)
  t.step(3600)
  assert.ok(t.firstTime > 306)
  assert.deepEqual(t.timeline(), [])
  t.seek(0)
  assert.equal(t.seconds, t.firstTime)
  assert.equal(t.read('light').brightness, 29)
})

test('Live has no simulation fallback, ignores unknowns, invalid data and superseded updates', () => {
  const t = make('light', 'tv')
  t.set('light', { on: true })
  const generation = t.connect(['light'])
  assert.deepEqual(t.read('light'), { available: false })
  assert.equal(t.read('tv'), undefined)
  assert.equal(t.set('light', { on: false }), false)
  assert.equal(t.ingest('tv', { on: true }, 1), false)
  assert.equal(t.ingest('light', { on: 1 }, 2), false)
  assert.equal(t.ingest('light', { on: false }, 2), true)
  assert.equal(t.ingest('light', { on: true }, 2), false)
  t.step(100)
  assert.equal(t.read('light').available, false)
  t.ingest('light', { brightness: 40 }, 3)
  assert.equal(t.read('light').on, undefined)
  t.disconnect()
  t.connect(['light'])
  assert.equal(t.ingest('light', { on: false }, 4, generation), false)
  t.simulate()
  assert.equal(t.read('light').on, true)
  assert.deepEqual(t.timeline(), [])
})

test('Live changes during replay stay behind a read-only time cursor', () => {
  const t = make('light')
  t.connect(['light'])
  t.ingest('light', { on: true }, 1)
  t.step(3)
  t.seek(2)
  assert.equal(t.mode, 'replay')
  assert.equal(
    t.enableControl(['light'], () => {}),
    false,
  )
  assert.equal(t.ingest('light', { on: false }, 2), true)
  t.step(1)
  assert.equal(t.read('light').on, true)
  t.resume()
  assert.equal(t.mode, 'live')
  assert.equal(t.read('light').on, false)
  assert.equal(t.now, 4)
})

test('Control requires live explicit light grant, fresh opposite state and single-use confirmation', async () => {
  let ms = 0
  const t = new DigitalTwin([device('light'), device('heater')], { clock: () => ms })
  const commands = []
  const send = async (c) => {
    commands.push(c)
  }
  assert.equal(t.enableControl(['light'], send), false)
  t.connect(['light', 'heater'])
  assert.equal(t.enableControl(['heater'], send), false)
  assert.equal(t.enableControl(['light'], send), true)
  assert.equal(t.request('light', true), undefined)
  t.ingest('light', { on: false }, 0)
  assert.equal(t.request('light', false), undefined)
  assert.equal(t.request('heater', true), undefined)
  const id = t.request('light', true)
  assert.equal(commands.length, 0)
  assert.deepEqual(await Promise.all([t.confirm(id), t.confirm(id)]), [true, false])
  assert.deepEqual(commands, [{ id: 'light', on: true, requestId: id }])
  assert.equal(t.read('light').on, false)
  const cancel = t.request('light', true)
  t.cancel()
  assert.equal(await t.confirm(cancel), false)
  const old = t.request('light', true)
  ms += 15500
  assert.equal(await t.confirm(old), false)
  const changed = t.request('light', true)
  t.ingest('light', { on: true }, 1)
  assert.equal(await t.confirm(changed), false)
  const away = t.request('light', false)
  t.disconnect()
  t.connect(['light'])
  assert.equal(await t.confirm(away), false)
  assert.equal(t.mode, 'live')
  assert.equal(commands.length, 1)
})

test('sandbox delays cancel on presence, handles fallback and detects cyclic rules', () => {
  const results = sandboxExamples()
  assert.equal(results.length, 6)
  assert.ok(
    results.every((t) => t.ok),
    JSON.stringify(results),
  )
  const rules = [true, false].map((flag) => ({
    name: 'flip',
    when: [{ id: 'light', field: 'on', value: !flag }],
    then: [{ id: 'light', patch: { on: flag } }],
  }))
  assert.throws(() => runSandbox({ devices: [device('light')], rules, events: [], until: 10 }), /loop/)
  const chain = rules.map((r, i) => ({ ...r, then: [{ id: i ? 'light' : 'other', patch: { on: true } }] }))
  const out = runSandbox({
    devices: [device('light'), device('light', 'other')],
    rules: chain,
    events: [],
    until: 10,
  })
  assert.equal(out.states.get('other').on, true)
})

test('private recording spans a day, hides future observations and excludes control capabilities', () => {
  const events = [
    { time: 30, id: 'presence', patch: { on: true } },
    { time: 30, id: 'light', patch: { on: true, brightness: 10 } },
    { time: 930, id: 'presence', patch: { on: false } },
    { time: 960, id: 'light', patch: { on: false } },
  ]
  const devices = [device('presence'), device('light')]
  const archive = reviewTwinHistory(devices, events, 86400)
  events[0].patch.on = false
  assert.equal(archive.enableControl, undefined)
  assert.equal(archive.read('presence').available, false)
  archive.seek(30)
  assert.equal(archive.read('presence').on, true)
  archive.seek(945)
  assert.equal(archive.read('light').on, true)
  assert.equal(archive.read('presence').on, false)
  archive.seek(86400)
  assert.equal(archive.read('light').on, false)
  assert.deepEqual(
    archive.timeline(2).map((e) => e.time),
    [930, 960],
  )
  assert.throws(() => reviewTwinHistory(devices, events.reverse(), 86400))
  assert.throws(() => reviewTwinHistory(devices, [{ time: 3, id: 'private', patch: { on: true } }]))
})

test('loss of a controlled light revokes the grant even if the device later recovers', async () => {
  const t = make('light')
  t.connect(['light'])
  t.ingest('light', { on: false }, 0)
  t.enableControl(['light'], () => assert.fail('obsolete grant'))
  const ticket = t.request('light', true)
  t.step(91)
  t.ingest('light', { on: false }, 1)
  assert.equal(t.mode, 'live')
  assert.equal(t.request('light', true), undefined)
  assert.equal(await t.confirm(ticket), false)
  t.enableControl(['light'], () => assert.fail('obsolete grant'))
  t.ingest('light', { available: false }, 2)
  assert.equal(t.mode, 'live')
})

test('simulation checkpoints do not stall at a fractional block boundary', () => {
  const t = make('light')
  t.step(213.7)
  for (let i = 0; i < 129; i++) t.set('light', { on: i % 2 === 0 })
  t.step(600)
  assert.equal(t.seconds, 813.7)
})
