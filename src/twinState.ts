import type { XZ } from './types.js'

export type TwinWeather = 'clear' | 'rain' | 'snow'
export type TwinMode = 'simulation' | 'live' | 'control' | 'replay'
export interface TwinState {
  on?: boolean
  available?: boolean
  /** Percentages. For curtains 100 means fully open. */
  brightness?: number
  position?: number
  target?: number
  battery?: number
  humidity?: number
  kelvin?: number
  color?: string
  temperature?: number
  co2?: number
  lux?: number
  /** Seconds remaining in an appliance cycle. */
  remaining?: number
  watts?: number
  at?: XZ
  /** Optional room alias supplied by the host. Empty means unknown. */
  zone?: string
  weather?: TwinWeather
  hour?: number
}
export interface TwinZone {
  at: XZ
  radius: number
  /** Degrees from north, clockwise. */
  yaw?: number
  /** Horizontal angle in degrees, defaults to 360. */
  fov?: number
  /** Simulated opaque lines in plan coordinates. */
  blockers?: [XZ, XZ][]
}
export interface TwinDevice {
  id: string
  room: string
  kind: TwinKind
  state?: TwinState
  zone?: TwinZone
}

const powered = { on: false, watts: 0 }
const binary = { on: false }
const cycle = { ...powered, remaining: 0 }
export const defaults = {
  light: { ...powered, brightness: 100, kelvin: 2700, color: '#fff2d6' },
  curtain: { position: 100, target: 100 },
  window: { on: false, position: 0, target: 0 },
  fan: powered,
  ac: { ...powered, temperature: 22 },
  heater: { ...powered, temperature: 24 },
  humidifier: powered,
  purifier: powered,
  tv: powered,
  speaker: powered,
  socket: powered,
  washer: cycle,
  dishwasher: cycle,
  climate: { temperature: 22, humidity: 45, co2: 550 },
  humidity: { humidity: 45 },
  presence: binary,
  motion: binary,
  door: binary,
  leak: binary,
  lux: { lux: 250 },
  robot: { ...powered, at: [0, 0], battery: 100, zone: '' },
  weather: { weather: 'clear', temperature: 16, humidity: 55, hour: 12 },
} satisfies Record<string, TwinState>
export type TwinKind = keyof typeof defaults
export const isWeather = (w: unknown): w is TwinWeather => w === 'clear' || w === 'rain' || w === 'snow'
const finite = (n: unknown, min: number, max: number) => typeof n === 'number' && n >= min && n <= max
export function point(p: unknown): p is XZ {
  return Array.isArray(p) && p.length === 2 && finite(p[0], -100000, 100000) && finite(p[1], -100000, 100000)
}

function valid(key: string, value: unknown) {
  switch (key) {
    case 'available':
    case 'on':
      return typeof value === 'boolean'
    case 'hour':
      return finite(value, 0, 24)
    case 'battery':
    case 'position':
    case 'brightness':
    case 'target':
    case 'humidity':
      return finite(value, 0, 100)
    case 'color':
      return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    case 'co2':
      return finite(value, 0, 1_000_000)
    case 'remaining':
      return finite(value, 0, 604_800)
    case 'temperature':
      return finite(value, -100, 200)
    case 'kelvin':
      return finite(value, 1000, 40000)
    case 'lux':
      return finite(value, 0, 500000)
    case 'watts':
      return finite(value, 0, 100000)
    case 'at':
      return point(value)
    case 'zone':
      return typeof value === 'string' && /^[a-zA-Z0-9_-]{0,80}$/.test(value)
    case 'weather':
      return isWeather(value)
    default:
      return false
  }
}

/** Copy primitive fields from an untrusted adapter, never retain an input object. */
export function clean(kind: TwinKind, patch: TwinState): TwinState | undefined {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return
  const entries = Object.entries(patch)
  if (!entries.length) return
  for (const [k, v] of entries) {
    if (k !== 'battery' && k !== 'available' && !Object.hasOwn(defaults[kind], k)) return
    if (!valid(k, v)) return
  }
  const value = Object.fromEntries(entries) as TwinState
  if (value.at) value.at = Object.freeze([...value.at]) as XZ
  return value
}

export function checkedZone(z: TwinZone) {
  if (
    !point(z.at) ||
    !finite(z.radius, 0.001, 100000) ||
    !Number.isFinite(z.yaw ?? 0) ||
    !finite(z.fov ?? 360, 0.001, 360) ||
    !(z.blockers ?? []).every(([p, q]) => point(p) && point(q))
  ) {
    throw new Error('Invalid twin sensor zone')
  }
  return structuredClone(z)
}

/** Idealised 2D field of view, not a radio propagation model. */
export function inTwinZone(zone: TwinZone, at: XZ): boolean {
  const [x, z] = zone.at
  const dx = at[0] - x,
    dz = at[1] - z,
    distance = Math.hypot(dx, dz)
  if (distance > zone.radius) return false
  if (distance < 1e-8) return true
  if (zone.fov && zone.fov < 360) {
    const yaw = ((zone.yaw ?? 0) * Math.PI) / 180
    if (Math.sin(yaw) * dx - Math.cos(yaw) * dz + 1e-9 < distance * Math.cos((zone.fov * Math.PI) / 360))
      return false
  }
  for (const [a, b] of zone.blockers ?? []) {
    const ex = b[0] - a[0],
      ez = b[1] - a[1],
      cross = dx * ez - dz * ex
    if (Math.abs(cross) < 1e-10) continue
    const t = ((a[0] - x) * ez - (a[1] - z) * ex) / cross
    const u = ((a[0] - x) * dz - (a[1] - z) * dx) / cross
    if (t > 1e-6 && t < 1 && u >= 0 && u <= 1) return false
  }
  return true
}

export type DeviceSpec = Pick<TwinDevice, 'id' | 'kind' | 'room' | 'zone'>
export interface Frame {
  time: number
  hour: number
  weather: TwinWeather
  values: Map<string, TwinState>
  distance: Map<string, number>
}
export const cloneFrame = (f: Frame): Frame => ({
  ...f,
  values: new Map(f.values),
  distance: new Map(f.distance),
})

const rated: Partial<Record<TwinKind, number>> = {
  fan: 25,
  ac: 820,
  heater: 500,
  humidifier: 28,
  purifier: 32,
  tv: 85,
  speaker: 14,
  socket: 0,
  washer: 420,
  dishwasher: 990,
  robot: 33,
  light: 11,
}
export function updateWatts(kind: TwinKind, value: TwinState) {
  if (kind in rated && kind !== 'socket')
    value.watts = value.on ? rated[kind]! * ((value.brightness ?? 100) / 100) : 0
}

export function apply(frame: Frame, d: DeviceSpec | undefined, patch: TwinState, sim: boolean) {
  if (patch.weather !== undefined) frame.weather = patch.weather
  if (patch.hour !== undefined) frame.hour = patch.hour % 24
  if (!d) return
  const { kind, id } = d
  const last = frame.values.get(id)!
  // A new snapshot after a disconnect must not revive stale fields.
  const state = !sim && !last.available && patch.available ? { ...patch } : { ...last, ...patch }
  if (sim) {
    if (kind === 'window' || kind === 'curtain') {
      if (patch.position !== undefined && patch.target === undefined) state.target = patch.position
      if (kind === 'window') {
        if (patch.on !== undefined && patch.target === undefined && patch.position === undefined)
          state.target = patch.on ? 100 : 0
        state.on = state.target! > 0
      }
    }
    if ((kind === 'washer' || kind === 'dishwasher') && state.on && !state.remaining)
      state.remaining = kind === 'washer' ? 2700 : 3600
    updateWatts(kind, state)
  }
  frame.values.set(id, Object.freeze(state))
}

/** A checked path is supplied by the apartment. Return to the dock by retracing this path. */
export class Patrol {
  readonly points: XZ[]
  readonly ends: number[] = [0]
  readonly length: number
  constructor(route: XZ[]) {
    if (!route.every(point)) throw new Error('Invalid robot route')
    this.points = []
    let total = 0
    for (const p of route) {
      const prev = this.points.at(-1)
      if (prev) {
        const d = Math.hypot(p[0] - prev[0], p[1] - prev[1])
        if (d < 1e-5) continue
        this.ends.push((total += d))
      }
      this.points.push(Object.freeze([...p]) as XZ)
    }
    this.length = total
  }

  move(f: Frame, id: string, before: TwinState, dt: number) {
    if (!before.on || !this.length) return
    const travelled = Math.min(2 * this.length, (f.distance.get(id) ?? 0) + dt * 0.34)
    const active = travelled < this.length * 2
    f.distance.set(id, active ? travelled : 0)
    const t = Math.min(travelled, 2 * this.length - travelled)
    let low = 0,
      high = this.ends.length - 1
    while (high > low + 1) {
      const mid = (low + high) >>> 1
      if (this.ends[mid] <= t) low = mid
      else high = mid
    }
    const a = this.points[low],
      b = this.points[high]
    const fraction = (t - this.ends[low]) / (this.ends[high] - this.ends[low])
    const at = Object.freeze([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]) as XZ
    const state = { ...before, at, on: active }
    updateWatts('robot', state)
    f.values.set(id, Object.freeze(state))
  }
}

function approach(v: number, goal: number, dt: number, tau: number) {
  return goal + (v - goal) * Math.exp(-dt / tau)
}

export function advanceSimulation(f: Frame, rooms: Map<string, DeviceSpec[]>, route: Patrol, dt: number) {
  if (!dt) return
  f.time += dt
  f.hour = (f.hour + dt / 3600) % 24
  let outdoor = f.weather === 'snow' ? -4 : f.weather === 'rain' ? 12 : 16
  let damp = f.weather === 'rain' ? 82 : 50
  const sky = Math.max(0, Math.sin(((f.hour - 6) * Math.PI) / 12)) * (f.weather === 'clear' ? 1100 : 420)
  for (const devices of rooms.values())
    for (const { kind, id } of devices) {
      const s = f.values.get(id)!
      if (!s.available) continue
      if (kind === 'weather') {
        outdoor = s.temperature ?? outdoor
        damp = s.humidity ?? damp
        f.values.set(id, Object.freeze({ ...s, weather: f.weather, hour: f.hour }))
      }
      if (kind === 'robot') route.move(f, id, s, dt)
      if ((kind === 'curtain' || kind === 'window') && s.target !== s.position) {
        const gap = s.target! - s.position!
        const position =
          s.position! + Math.sign(gap) * Math.min(dt * (kind === 'window' ? 32 : 16), Math.abs(gap))
        f.values.set(id, Object.freeze({ ...s, position }))
      }
      if ((kind === 'washer' || kind === 'dishwasher') && s.on) {
        const remaining = Math.max(0, s.remaining! - dt)
        const value = { ...s, remaining, on: remaining > 0 }
        updateWatts(kind, value)
        f.values.set(id, Object.freeze(value))
      }
    }

  for (const devices of rooms.values()) {
    let light = 0,
      screen = 1,
      air = 0,
      fan = 0,
      humidifier = 0,
      occupied = 0,
      heat = 0,
      ac = 0
    for (const { kind, id } of devices) {
      const s = f.values.get(id)!
      if (!s.available) continue
      if (kind === 'curtain') screen = Math.min(screen, (s.position! + 1) / 101)
      if (kind === 'window') air = Math.max(air, s.position! / 100)
      if (!s.on) continue
      if (kind === 'light') light += s.brightness! * 3.2
      if (kind === 'fan') fan = 1
      if (kind === 'heater') heat = s.temperature!
      if (kind === 'ac') ac = s.temperature!
      if (kind === 'humidifier') humidifier = 1
      if (kind === 'presence') occupied = 1
    }
    for (const { kind, id } of devices) {
      const s = f.values.get(id)!
      if (!s.available) continue
      if (kind === 'lux') {
        const lux = Math.round(sky * screen + light)
        if (lux !== s.lux) f.values.set(id, Object.freeze({ ...s, lux }))
      }
      if (kind !== 'climate' && kind !== 'humidity') continue
      const vent = Math.min(1, air + fan * 0.45)
      const humidity = approach(
        s.humidity!,
        Math.min(100, 42 + humidifier * 23 + occupied * 4 + (damp - 42) * vent * 0.55),
        dt,
        950 / (1 + vent * 3),
      )
      if (kind === 'humidity') {
        f.values.set(id, Object.freeze({ ...s, humidity }))
        continue
      }
      const setpoint = ac || heat || 21 + occupied * 0.6 + screen * sky * 0.0018
      const temperature = approach(
        s.temperature!,
        setpoint + (outdoor - setpoint) * vent * 0.58,
        dt,
        (heat || ac ? 540 : 2400) / (1 + vent * 4),
      )
      const co2 = approach(s.co2!, 420 + (occupied * 900) / (1 + vent * 7), dt, 1800 / (1 + vent * 6))
      f.values.set(id, Object.freeze({ ...s, temperature, humidity, co2 }))
    }
  }
}
