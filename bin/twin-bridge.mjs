/**
 * Node-only, opt-in adapter. No listener, discovery, automatic startup or secrets in plans.
 * Identity mapping is private host configuration and never comes from the walkable scene.
 */
import { env } from 'node:process'

const invalid = () => {
  throw new Error('Invalid private twin bridge configuration')
}
const unavailable = Object.freeze({ available: false })
const compatible = {
  light: ['light'],
  cover: ['curtain', 'window'],
  binary_sensor: ['motion', 'presence', 'door', 'window', 'leak'],
  media_player: ['tv', 'speaker'],
  switch: ['socket', 'fan', 'purifier', 'humidifier', 'heater', 'ac', 'washer', 'dishwasher'],
  climate: ['ac', 'heater'],
  fan: ['fan', 'purifier'],
  humidifier: ['humidifier'],
  vacuum: ['robot'],
  weather: ['weather'],
  sensor: [
    'climate',
    'humidity',
    'lux',
    'light',
    'socket',
    'presence',
    'motion',
    'door',
    'leak',
    'robot',
    'washer',
    'dishwasher',
  ],
}

function checkedOrigin(raw) {
  let u
  try {
    u = new URL(raw)
  } catch {
    invalid()
  }
  const loopback = u.hostname === '127.0.0.1' || u.hostname === '[::1]'
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== '/' ||
    !(u.protocol === 'https:' || (loopback && u.protocol === 'http:'))
  )
    invalid()
  return u.origin
}
function checkedBindings(twin, bindings) {
  if (!Array.isArray(bindings) || !bindings.length || bindings.length > 128) invalid()
  const byId = new Map(),
    entities = new Set()
  for (const b of bindings) {
    if (
      !b ||
      typeof b.id !== 'string' ||
      typeof b.entityId !== 'string' ||
      !/^[a-z_]+\.[a-z0-9_]{1,200}$/.test(b.entityId) ||
      byId.has(b.id) ||
      entities.has(b.entityId)
    )
      invalid()
    const { id, entityId, field, control = false } = b
    const domain = entityId.split('.')[0],
      kind = twin.kind(id)
    if (!Object.hasOwn(compatible, domain) || !compatible[domain].includes(kind)) invalid()
    if (typeof control !== 'boolean' || (control && domain !== 'light')) invalid()
    if (domain === 'sensor') {
      const fields = {
        climate: ['temperature', 'co2', 'humidity'],
        humidity: ['humidity'],
        lux: ['lux'],
        socket: ['watts'],
        washer: ['remaining'],
        dishwasher: ['remaining'],
      }
      if (field !== 'battery' && !fields[kind]?.includes(field)) invalid()
    } else if (field !== undefined) invalid()
    let region
    if (b.zone) {
      if (domain !== 'vacuum' || !/^[a-z_]{1,60}$/.test(b.zone.attribute) || !b.zone.rooms) invalid()
      const rooms = new Map(Object.entries(b.zone.rooms))
      if (
        !rooms.size ||
        [...rooms.values()].some((alias) => typeof alias !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(alias))
      )
        invalid()
      region = { attribute: b.zone.attribute, rooms }
    }
    byId.set(id, { id, entityId, domain, field, control, region })
    entities.add(entityId)
  }
  return byId
}

function celsius(value, unit) {
  if (unit === '°F') return ((value - 32) * 5) / 9
  if (unit === 'K') return value - 273.15
  if (unit && unit !== '°C') return NaN
  return value
}
function observation(binding, raw) {
  if (raw?.entity_id !== binding.entityId || typeof raw.state !== 'string') return unavailable
  const { state } = raw,
    a = raw.attributes ?? {}
  if (!state || state === 'unavailable' || state === 'unknown') return unavailable
  switch (binding.domain) {
    case 'sensor': {
      if (!state.trim() || !Number.isFinite(Number(state))) return unavailable
      let value = Number(state)
      const unit = a.unit_of_measurement
      if (binding.field === 'temperature') value = celsius(value, unit)
      else if (binding.field === 'watts' && unit === 'kW') value *= 1000
      else if (binding.field === 'remaining' && unit === 'min') value *= 60
      else if (
        unit &&
        unit !==
          { battery: '%', humidity: '%', watts: 'W', remaining: 's', co2: 'ppm', lux: 'lx' }[binding.field]
      )
        return unavailable
      return { [binding.field]: value }
    }
    case 'light': {
      if (!['on', 'off'].includes(state)) return unavailable
      const result = { on: state === 'on' }
      if (Number.isFinite(a.brightness)) result.brightness = Math.round((a.brightness * 100) / 255)
      if (Number.isFinite(a.color_temp_kelvin)) result.kelvin = a.color_temp_kelvin
      const rgb = a.rgb_color
      if (Array.isArray(rgb) && rgb.length === 3 && rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255))
        result.color = '#' + rgb.map((c) => c.toString(16).padStart(2, '0')).join('')
      return result
    }
    case 'cover':
      if (Number.isFinite(a.current_position)) return { position: a.current_position }
      return state === 'closed' ? { position: 0 } : state === 'open' ? { position: 100 } : unavailable
    case 'vacuum':
      if (!['docked', 'idle', 'paused', 'cleaning', 'returning'].includes(state)) return unavailable
      return {
        on: state === 'cleaning' || state === 'returning',
        ...(binding.region
          ? { zone: binding.region.rooms.get(String(a[binding.region.attribute])) ?? '' }
          : {}),
        ...(Number.isFinite(a.battery_level) ? { battery: a.battery_level } : {}),
      }
    case 'media_player':
      return ['off', 'standby', 'on', 'playing', 'paused', 'buffering', 'idle'].includes(state)
        ? { on: !['off', 'standby'].includes(state) }
        : unavailable
    case 'weather': {
      const weather = ['snowy', 'snowy-rainy'].includes(state)
        ? 'snow'
        : ['rainy', 'pouring', 'lightning-rainy', 'hail'].includes(state)
          ? 'rain'
          : [
                'clear-night',
                'cloudy',
                'fog',
                'lightning',
                'partlycloudy',
                'sunny',
                'windy',
                'windy-variant',
              ].includes(state)
            ? 'clear'
            : undefined
      if (!weather) return unavailable
      return {
        weather,
        ...(Number.isFinite(a.temperature) ? { temperature: celsius(a.temperature, a.temperature_unit) } : {}),
        ...(Number.isFinite(a.humidity) ? { humidity: a.humidity } : {}),
      }
    }
    case 'climate':
      return ['off', 'heat', 'cool', 'heat_cool', 'auto', 'dry', 'fan_only'].includes(state)
        ? { on: state !== 'off' }
        : unavailable
    default:
      return state === 'on' || state === 'off' ? { on: state === 'on' } : unavailable
  }
}

// A single observed state is enough. Never parse full service responses, attributes or error pages into history.
async function readEntity(response) {
  const maxBytes = 65536
  const reader = response.body?.getReader()
  if (!reader) throw Error()
  const decoder = new TextDecoder()
  let count = 0,
    json = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(json + decoder.decode())
      count += value.byteLength
      if (count > maxBytes) throw Error()
      json += decoder.decode(value, { stream: true })
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}

/**
 * @param {import('../dist/twin.js').DigitalTwin} twin
 * @param {{baseUrl:string, bindings:{id:string,entityId:string,field?:string,control?:boolean,zone?:{attribute:string,rooms:Record<string,string>}}[], pollMs?:number, timeoutMs?:number, fetch?:typeof fetch}} options
 */
export function createTwinBridge(twin, options) {
  if (!options || 'token' in options) invalid()
  const { baseUrl, bindings, pollMs = 5000, timeoutMs = 4000, fetch: transport = globalThis.fetch } = options
  const origin = checkedOrigin(baseUrl),
    targets = checkedBindings(twin, bindings)
  if (
    typeof transport !== 'function' ||
    !Number.isInteger(pollMs) ||
    pollMs < 1000 ||
    pollMs > 60000 ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 10 ||
    timeoutMs > 30000
  )
    invalid()
  let active
  const current = (s) => !!s && active === s && twin.isConnected(s.generation)
  function stop() {
    const s = active
    if (!s) return
    active = undefined
    s.auth = undefined
    clearTimeout(s.timer)
    s.controller.abort()
    if (twin.isConnected(s.generation)) twin.disconnect()
  }
  // Also bound the wait for an injected transport that ignores AbortSignal.
  async function request(s, binding, on) {
    if (!current(s)) throw Error()
    const write = typeof on === 'boolean'
    const path = write ? '/api/services/light/turn_' + (on ? 'on' : 'off') : '/api/states/' + binding.entityId
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), timeoutMs)
    const signal = AbortSignal.any([s.controller.signal, deadline.signal])
    let abort
    const stopped = new Promise((_, reject) => {
      abort = () => reject(Error())
      signal.addEventListener('abort', abort, { once: true })
    })
    async function perform() {
      const res = await transport(origin + path, {
        method: write ? 'POST' : 'GET',
        signal,
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        headers: { Authorization: s.auth, 'Content-Type': 'application/json' },
        ...(write ? { body: JSON.stringify({ entity_id: binding.entityId }) } : {}),
      })
      if (signal.aborted || !current(s) || res.redirected || !res.ok || write) {
        void res.body?.cancel().catch(() => {})
        if (current(s) && !signal.aborted && (res.status === 401 || res.status === 403)) stop()
        if (signal.aborted || !current(s) || !res.ok || res.redirected) throw Error()
        return
      }
      return readEntity(res)
    }
    try {
      return await Promise.race([perform(), stopped])
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    }
  }
  async function refresh(s, b) {
    if (!current(s)) return false
    const seq = ++s.seq
    let patch = unavailable
    try {
      patch = observation(b, await request(s, b))
    } catch {
      /* Discard private transport messages. */
    }
    if (!current(s)) return false
    if (!twin.ingest(b.id, patch, seq, s.generation)) {
      twin.ingest(b.id, unavailable, seq, s.generation)
      return false
    }
    return patch.available !== false
  }
  async function poll() {
    const s = active
    if (!current(s)) return false
    if (s.polling) return s.polling
    const iterator = targets.values()
    let ok = true
    async function worker() {
      for (let item = iterator.next(); current(s) && !item.done; item = iterator.next()) {
        if (s.writing === item.value.id) continue
        if (!(await refresh(s, item.value))) ok = false
      }
    }
    s.polling = Promise.all(Array.from({ length: Math.min(4, targets.size) }, worker)).then(
      () => current(s) && ok,
    )
    try {
      return await s.polling
    } finally {
      s.polling = undefined
    }
  }
  async function start() {
    if (current(active)) return poll()
    if (active) stop()
    const token = env.LOFT5_HA_TOKEN
    if (!token || /\s/.test(token)) throw new Error('Set LOFT5_HA_TOKEN on the private host')
    const s = (active = {
      generation: twin.connect([...targets.keys()]),
      auth: 'Bearer ' + token,
      seq: 0,
      controller: new AbortController(),
    })
    async function cycle() {
      const ok = await poll()
      if (current(s)) {
        s.timer = setTimeout(cycle, pollMs)
        s.timer.unref()
      } else if (active === s) stop()
      return ok
    }
    return cycle()
  }
  function disableControl() {
    if (current(active)) twin.disableControl()
  }
  function enableControl() {
    const s = active
    if (!current(s)) return false
    const ids = [...targets.values()].filter((b) => b.control).map((b) => b.id)
    return twin.enableControl(ids, async ({ id, on }) => {
      const b = targets.get(id)
      if (!current(s) || !b?.control || b.domain !== 'light' || s.writing || typeof on !== 'boolean')
        throw Error()
      s.writing = id
      try {
        await request(s, b, on)
        if (!(await refresh(s, b)) || !current(s) || twin.mode !== 'control' || twin.read(id)?.on !== on)
          throw Error()
      } catch {
        if (current(s)) {
          twin.disableControl()
          if (twin.read(id)?.on !== on) twin.ingest(id, unavailable, ++s.seq, s.generation)
        }
        throw new Error('Command not confirmed')
      } finally {
        s.writing = undefined
      }
    })
  }
  return Object.freeze({
    start,
    stop,
    poll,
    enableControl,
    disableControl,
    get running() {
      return current(active)
    },
  })
}
