import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DigitalTwin } from '../dist/twin.js'
import { createTwinBridge } from '../bin/twin-bridge.mjs'

// A reserved example name and synthetic process-local secret. Every transport is injected.
const baseUrl = 'https://fake.invalid'
const fake = 'test-fixture-not-a-token'
const room = 'main'
const lamp = { id: 'lamp', entityId: 'light.sample' }
const unit = { id: 'lamp', kind: 'light', room }
function auth(t, value = fake) {
  const prior = process.env.LOFT5_HA_TOKEN
  if (value) process.env.LOFT5_HA_TOKEN = value
  else delete process.env.LOFT5_HA_TOKEN
  t.after(() => {
    if (prior === undefined) delete process.env.LOFT5_HA_TOKEN
    else process.env.LOFT5_HA_TOKEN = prior
  })
}
function reply(state = 'off', entity_id = lamp.entityId, attributes = {}) {
  return Response.json({ state, entity_id, attributes, context: { user_id: 'private' } })
}
function setup(t, fetch, opts = {}) {
  auth(t)
  const twin = new DigitalTwin([unit, { id: 'tv', kind: 'tv', room }])
  const bindings = [{ ...lamp, control: true }]
  const bridge = createTwinBridge(twin, { baseUrl, bindings, fetch, ...opts })
  t.after(bridge.stop)
  return { twin, bridge, bindings }
}

test('bridge requires explicit start and server secret, rejects loose or conflicting bindings', async (t) => {
  auth(t, '')
  const twin = new DigitalTwin([unit])
  const opts = { baseUrl, bindings: [lamp], fetch: () => assert.fail('never called') }
  const b = createTwinBridge(twin, opts)
  assert.equal(await b.poll(), false)
  assert.equal(b.running, false)
  assert.equal(b.enableControl(), false)
  await assert.rejects(b.start(), /LOFT5_HA_TOKEN/)
  assert.equal(twin.mode, 'simulation')
  for (const bad of [
    { baseUrl: 'https://fake.invalid/api' },
    { baseUrl: 'http://fake.invalid' },
    { baseUrl: 'https://u:pass@fake.invalid' },
    { baseUrl: 'file:///tmp/' },
    { baseUrl: 'https://fake.invalid?token=a' },
    { token: 'unsafe' },
    { bindings: [lamp, lamp] },
    { bindings: [] },
    { bindings: [{ ...lamp, id: 'absent' }] },
    { bindings: [{ ...lamp, entityId: 'light.*' }] },
    { bindings: [{ ...lamp, entityId: 'switch.x', control: true }] },
    { bindings: [{ ...lamp, entityId: 'light.foo/bar' }] },
    { bindings: [{ ...lamp, entityId: 'sensor.power', field: 'unknown' }] },
    { bindings: [{ ...lamp, control: 'yes' }] },
  ])
    assert.throws(() => createTwinBridge(twin, { ...opts, ...bad }), /configuration/)
})

test('GET is exact, private observations are reduced, transport cannot follow redirects, no control grant by default', async (t) => {
  const seen = []
  const { twin, bridge } = setup(
    t,
    async (url, init) => {
      seen.push([url, init])
      return reply('on', lamp.entityId, {
        brightness: 128,
        rgb_color: [40, 0, 255],
        friendly_name: 'private',
        color_temp_kelvin: 3100,
      })
    },
    { bindings: [lamp] },
  )
  assert.deepEqual(seen, [])
  assert.equal(await bridge.start(), true)
  assert.equal(twin.mode, 'live')
  assert.equal(twin.read('tv'), undefined)
  assert.equal(bridge.enableControl(), false)
  assert.equal(twin.request('lamp', false), undefined)
  assert.equal(seen.length, 1)
  const [[url, init]] = seen
  assert.equal(url, baseUrl + '/api/states/light.sample')
  assert.equal(init.redirect, 'error')
  assert.equal(init.method, 'GET')
  assert.equal(init.headers.Authorization, 'Bearer ' + fake)
  assert.equal(init.cache, 'no-store')
  assert.deepEqual(twin.read('lamp'), {
    available: true,
    on: true,
    brightness: 50,
    kelvin: 3100,
    color: '#2800ff',
  })
  assert.doesNotMatch(JSON.stringify([bridge, twin, twin.timeline()]), /private|test-fixture|light\.sample/)
  bridge.stop()
  assert.equal(twin.read('lamp').available, false)
  assert.equal(bridge.running, false)
})

test('allowlisted relay dispatches exactly one POST, ignores service response, verifies with a fresh GET', async (t) => {
  let lampState = 'off'
  const calls = []
  const { twin, bridge, bindings } = setup(t, async (url, init) => {
    calls.push([url, init.method, init.body])
    if (init.method === 'POST') {
      lampState = 'on'
      return Response.json([{ entity_id: 'unrelated', attributes: { private: true } }])
    }
    return reply(lampState)
  })
  bindings[0].entityId = 'light.mutated'
  await bridge.start()
  assert.equal(bridge.enableControl(), true)
  const id = twin.request('lamp', true)
  assert.ok(id)
  await bridge.poll() // same state heartbeat should not invalidate the pending confirmation
  assert.equal(calls.length, 2)
  assert.equal(await twin.confirm(id), true)
  assert.equal(await twin.confirm(id), false)
  assert.deepEqual(calls.slice(2), [
    [baseUrl + '/api/services/light/turn_on', 'POST', '{"entity_id":"light.sample"}'],
    [baseUrl + '/api/states/light.sample', 'GET', undefined],
  ])
  assert.equal(twin.read('lamp').on, true)
  const canceled = twin.request('lamp', false)
  bridge.disableControl()
  assert.equal(await twin.confirm(canceled), false)
  assert.equal(twin.mode, 'live')
})

test('snapshot mismatch disables Control and never retries a write', async (t) => {
  let writes = 0
  const { twin, bridge } = setup(t, async (_, init) => {
    if (init.method === 'POST') {
      writes++
      return reply('on')
    }
    return reply('off')
  })
  await bridge.start()
  bridge.enableControl()
  const id = twin.request('lamp', true)
  assert.equal(await twin.confirm(id), false)
  assert.equal(twin.mode, 'live')
  assert.notEqual(twin.read('lamp').on, true)
  await bridge.poll()
  assert.equal(twin.read('lamp').available, true)
  bridge.stop()
  await bridge.start()
  assert.equal(await twin.confirm(id), false)
  assert.equal(writes, 1)
})

test('oversize, invalid entity, unknown values, timeout, malformed data and rejected credentials fail closed', async (t) => {
  const results = [
    () => reply('on', 'light.unrelated'),
    () => reply('unavailable'),
    () => reply('on', lamp.entityId, { brightness: 300 }),
    () => new Response('{'),
    () => new Response('x'.repeat(65537)),
    () => new Promise(() => {}),
    () => {
      throw Error('private details')
    },
  ]
  const { twin, bridge } = setup(t, () => results.shift()(), { timeoutMs: 25 })
  assert.equal(await bridge.start(), false)
  while (results.length) {
    assert.equal(await bridge.poll(), false)
    assert.equal(twin.read('lamp').available, false)
  }
  results.push(
    () => reply('on'),
    () => new Response('private', { status: 401 }),
  )
  assert.equal(await bridge.poll(), true)
  assert.equal(bridge.enableControl(), true)
  const pending = twin.request('lamp', false)
  assert.equal(await bridge.poll(), false)
  assert.equal(bridge.running, false)
  assert.equal(await twin.confirm(pending), false)
  assert.equal(twin.mode, 'live')
})

test('concurrent polls coalesce, stop aborts and drops old callbacks', async (t) => {
  let later,
    seen = 0,
    signal
  const { twin, bridge } = setup(t, async (_, init) => {
    if (++seen > 1) return reply('off')
    signal = init.signal
    return new Promise((resolve) => {
      later = resolve
    })
  })
  const a = bridge.start()
  const b = bridge.poll()
  assert.equal(seen, 1)
  bridge.stop()
  assert.equal(signal.aborted, true)
  assert.deepEqual(await Promise.all([a, b]), [false, false])
  assert.equal(await bridge.start(), true)
  later(reply('on'))
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(twin.read('lamp').on, false)
  twin.simulate()
  assert.equal(await bridge.poll(), false)
  assert.equal(twin.mode, 'simulation')
})

test('observations map sensor units, covers, weather, media and known robot status without guessing locations', async (t) => {
  auth(t)
  const records = [
    ['climate', 'sensor.a', '68', { unit_of_measurement: '°F' }, { temperature: 20 }, 'temperature'],
    ['humidity', 'sensor.b', '58', { unit_of_measurement: '%' }, { humidity: 58 }, 'humidity'],
    ['socket', 'sensor.c', '1.2', { unit_of_measurement: 'kW' }, { watts: 1200 }, 'watts'],
    ['door', 'binary_sensor.d', 'on', {}, { on: true }],
    ['curtain', 'cover.a', 'open', { current_position: 45 }, { position: 45 }],
    ['weather', 'weather.a', 'snowy', { temperature: -6 }, { weather: 'snow', temperature: -6 }],
    ['tv', 'media_player.a', 'playing', {}, { on: true }],
    ['robot', 'vacuum.a', 'cleaning', { battery_level: 85 }, { on: true, battery: 85 }],
  ]
  const twin = new DigitalTwin(records.map(([kind]) => ({ id: kind, kind, room })))
  const bridge = createTwinBridge(twin, {
    baseUrl,
    bindings: records.map(([id, entityId, , , , field]) => ({ id, entityId, field })),
    fetch: async (url) => {
      const [, id, state, attributes] = records.find(([, id]) => url.endsWith('/' + id))
      return reply(state, id, attributes)
    },
  })
  t.after(bridge.stop)
  assert.equal(await bridge.start(), true)
  for (const [id, , , , expected] of records) assert.deepEqual(twin.read(id), { available: true, ...expected })
})

test('robot location appears only with a known local alias, never retains a missing zone', async (t) => {
  auth(t)
  const twin = new DigitalTwin([{ id: 'bot', kind: 'robot', room }])
  let current = 'private'
  const bridge = createTwinBridge(twin, {
    baseUrl,
    bindings: [
      { id: 'bot', entityId: 'vacuum.bot', zone: { attribute: 'current_room', rooms: { private: 'study' } } },
    ],
    fetch: async () => reply('cleaning', 'vacuum.bot', { current_room: current }),
  })
  t.after(bridge.stop)
  assert.equal(await bridge.start(), true)
  assert.equal(twin.read('bot').zone, 'study')
  current = 'unknown'
  await bridge.poll()
  assert.equal(twin.read('bot').zone, '')
  assert.doesNotMatch(JSON.stringify(twin.timeline()), /private|unknown/)
})

test('failed POST disables control, retains no queued writes and ignores request replay', async (t) => {
  let writes = 0
  const { bridge, twin } = setup(t, async (_, init) => {
    if (init.method === 'POST') {
      writes++
      throw Error('private')
    }
    return reply()
  })
  await bridge.start()
  bridge.enableControl()
  const pending = twin.request('lamp', true)
  assert.equal(await twin.confirm(pending), false)
  assert.equal(twin.mode, 'live')
  assert.equal(twin.read('lamp').available, false)
  await bridge.poll()
  assert.equal(await twin.confirm(pending), false)
  assert.equal(writes, 1)
  assert.doesNotMatch(JSON.stringify(twin.timeline()), /private/)
})
