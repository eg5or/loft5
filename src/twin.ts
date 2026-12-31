import type { XZ } from './types.js'
import {
  type TwinWeather,
  type TwinMode,
  type TwinState,
  type TwinDevice,
  type DeviceSpec,
  type Frame,
  apply,
  cloneFrame,
  advanceSimulation,
  checkedZone,
  clean,
  defaults,
  inTwinZone,
  isWeather,
  Patrol,
  point,
} from './twinState.js'

export type { TwinWeather, TwinMode, TwinKind, TwinState, TwinDevice, TwinZone } from './twinState.js'
export { inTwinZone } from './twinState.js'
export {
  sandboxExamples,
  runSandbox,
  type SandboxRule,
  type SandboxEvent,
  type SandboxResult,
} from './twinSandbox.js'

export interface TwinOptions {
  route?: XZ[]
  hour?: number
  weather?: TwinWeather
  /** Live heartbeat timeout in seconds. Use periodic snapshots for unchanged devices. */
  staleAfter?: number
  /** Monotonic milliseconds. For tests only. */
  clock?: () => number
}
export interface TwinRecord {
  time: number
  id: string
  patch: TwinState
  source: 'simulation' | 'sensor' | 'live' | 'timeout' | 'environment' | 'disconnect'
}
export interface TwinCommand {
  id: string
  on: boolean
  requestId: string
}
type Send = (command: Readonly<TwinCommand>) => void | Promise<void>
interface Block {
  start: Frame
  events: TwinRecord[]
}
interface Peer {
  seq: number
  time: number
  received: number
}

const unavailable = Object.freeze({ available: false })
const environmentId = '@environment'
let serial = 0

/**
 * No DOM, network, storage or implicit actions. The host supplies the elapsed
 * time, a stream of observations and (only if enabled) a command transport.
 */
export class DigitalTwin {
  readonly #specs = new Map<string, DeviceSpec>()
  readonly #rooms = new Map<string, DeviceSpec[]>()
  readonly #route: Patrol
  readonly #clock: () => number
  readonly #staleAfter: number
  #sim: Frame
  #live?: Frame
  #view?: Frame
  #blocks: Block[] = []
  #epoch = 0
  #connected = false
  #peers = new Map<string, Peer>()
  #send?: Send
  #allowed = new Set<string>()
  #sending = false
  #ticket?: { command: TwinCommand; ms: number; time: number; seq: number }
  #previous?: XZ
  #motionUntil = new Map<string, number>()

  constructor(devices: TwinDevice[], options: TwinOptions = {}) {
    const { hour = 12, weather = 'clear', staleAfter = 90, clock = () => performance.now() } = options
    if (
      !isWeather(weather) ||
      !Number.isFinite(hour) ||
      hour < 0 ||
      hour > 24 ||
      !Number.isFinite(staleAfter) ||
      staleAfter <= 0
    )
      throw new Error('Invalid twin settings')
    this.#clock = clock
    this.#staleAfter = staleAfter
    this.#route = new Patrol(options.route ?? [])
    this.#sim = { time: 0, weather, hour: hour % 24, values: new Map(), distance: new Map() }
    for (const { id, room, kind, zone, state } of devices) {
      if (!id || id === environmentId || this.#specs.has(id) || !room || !Object.hasOwn(defaults, kind)) {
        throw new Error('Invalid or duplicate twin device')
      }
      const spec = { id, room, kind, zone: zone && checkedZone(zone) }
      this.#specs.set(id, spec)
      if (!this.#rooms.has(room)) this.#rooms.set(room, [])
      this.#rooms.get(room)!.push(spec)
      const initial: TwinState = { available: true, ...defaults[kind] }
      if (kind === 'weather') {
        initial.hour = this.#sim.hour
        initial.weather = this.#sim.weather
        initial.temperature = this.#outdoorTemperature(this.#sim.weather)
      }
      if (kind === 'robot' && this.#route.points[0]) initial.at = this.#route.points[0]
      const base = clean(kind, initial)!
      const patch = state && Object.keys(state).length ? clean(kind, state) : {}
      if (!patch) throw new Error('Invalid twin device state: ' + id)
      this.#sim.values.set(id, base)
      apply(this.#sim, spec, patch, true)
    }
    this.#restartHistory()
  }

  get mode(): TwinMode {
    if (this.#view) return 'replay'
    return this.#live ? (this.#send ? 'control' : 'live') : 'simulation'
  }
  get #current(): Frame {
    return this.#live ?? this.#sim
  }
  get #visible(): Frame {
    return this.#view ?? this.#current
  }
  get seconds(): number {
    return this.#visible.time
  }
  get now(): number {
    return this.#current.time
  }
  get firstTime(): number {
    return this.#blocks[0].start.time
  }
  get hour(): number {
    return this.#visible.hour
  }
  get weather(): TwinWeather {
    return this.#visible.weather
  }
  /** Frames are immutable. Re-read after step(), set(), ingest() or seek(). */
  read(id: string): Readonly<TwinState> | undefined {
    return this.#visible.values.get(id)
  }

  /** All changes between checkpoints are bounded. No history is persisted. */
  #restartHistory() {
    this.#view = undefined
    this.#blocks = [{ start: cloneFrame(this.#current), events: [] }]
  }
  #checkpoint() {
    const last = this.#blocks.at(-1)!
    if (last.events.length < 128 && this.now < last.start.time + 300) return
    this.#blocks.push({ start: cloneFrame(this.#current), events: [] })
    if (this.#blocks.length > 580) this.#blocks.shift()
  }
  #outdoorTemperature(weather: TwinWeather) {
    return weather === 'snow' ? -4 : weather === 'rain' ? 12 : 16
  }
  #apply(f: Frame, id: string, patch: TwinState) {
    apply(f, this.#specs.get(id), patch, !this.#live)
    if (id === environmentId) {
      for (const d of this.#specs.values())
        if (d.kind === 'weather') {
          apply(f, d, { ...patch, temperature: this.#outdoorTemperature(f.weather) }, true)
        }
    }
  }
  #record(id: string, patch: TwinState, source: TwinRecord['source']) {
    this.#checkpoint()
    this.#apply(this.#current, id, patch)
    this.#blocks.at(-1)!.events.push(Object.freeze({ time: this.now, id, patch: Object.freeze(patch), source }))
  }
  timeline(limit = Infinity): TwinRecord[] {
    const out: TwinRecord[] = []
    for (let b = this.#blocks.length - 1; b >= 0 && out.length < limit; b--) {
      const events = this.#blocks[b].events
      for (let i = events.length - 1; i >= 0 && out.length < limit; i--) out.push(events[i])
    }
    return out.reverse()
  }
  #advance(f: Frame, dt: number) {
    if (this.#live) f.time += dt
    else advanceSimulation(f, this.#rooms, this.#route, dt)
  }
  /** Seek is read-only. Incoming Live snapshots continue to update the head. */
  seek(seconds: number): boolean {
    if (!Number.isFinite(seconds)) return false
    this.disableControl()
    const time = Math.min(this.now, Math.max(this.firstTime, seconds))
    let i = this.#blocks.length - 1
    while (i > 0 && this.#blocks[i].start.time > time) i--
    const { start, events } = this.#blocks[i]
    const view = cloneFrame(start)
    for (const e of events) {
      if (e.time > time) break
      this.#advance(view, e.time - view.time)
      this.#apply(view, e.id, e.patch)
    }
    this.#advance(view, time - view.time)
    this.#view = time === this.now ? cloneFrame(this.#current) : view
    return true
  }
  resume() {
    this.#view = undefined
    this.#ticket = undefined
  }

  set(id: string, patch: TwinState): boolean {
    if (this.mode !== 'simulation') return false
    const device = this.#specs.get(id)
    const value = device && clean(device.kind, patch)
    if (!value) return false
    this.#record(id, value, 'simulation')
    return true
  }
  environment(hour: number, weather: TwinWeather): boolean {
    if (this.mode !== 'simulation' || !isWeather(weather) || !Number.isFinite(hour) || hour < 0 || hour > 24)
      return false
    this.#record(environmentId, { hour: hour % 24, weather }, 'environment')
    return true
  }
  /** One local observer. Leaving the field clears presence; motion holds for 3s. */
  observe(at: XZ | null): boolean {
    if (this.mode !== 'simulation' || (at !== null && !point(at))) return false
    const moving =
      !!at && (!this.#previous || Math.hypot(at[0] - this.#previous[0], at[1] - this.#previous[1]) > 0.015)
    if (!at) this.#previous = undefined
    else if (moving) this.#previous = [...at]
    for (const { id, kind, zone } of this.#specs.values()) {
      if (!zone || (kind !== 'presence' && kind !== 'motion')) continue
      const state = this.#sim.values.get(id)!
      if (!state.available) continue
      const inside = !!at && inTwinZone(zone, at)
      if (kind === 'motion') {
        if (!inside || !moving) continue
        this.#motionUntil.set(id, this.now + 3)
      }
      if (inside !== state.on) this.#record(id, { on: inside }, 'sensor')
    }
    return true
  }
  step(seconds: number) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 86400)
      throw new RangeError('Twin step must be 0..86400 seconds')
    if (!this.#live && this.#view) return
    if (this.#live) {
      this.#advance(this.#live, seconds)
      const ms = this.#clock()
      for (const [id, peer] of this.#peers)
        if (this.#live.values.get(id)?.available && this.#expired(peer, ms)) {
          this.#record(id, unavailable, 'timeout')
          if (this.#allowed.has(id)) this.disableControl()
        }
    } else {
      const end = this.now + seconds
      // Split long accelerations at checkpoints and scheduled sensor edges.
      while (this.now < end) {
        let next = Math.min(end, this.#blocks.at(-1)!.start.time + 300)
        for (const expiry of this.#motionUntil.values()) next = Math.min(next, expiry)
        this.#advance(this.#sim, next - this.now)
        this.#sim.time = next
        for (const [id, expiry] of this.#motionUntil)
          if (expiry <= this.now) {
            this.#motionUntil.delete(id)
            if (this.read(id)?.on) this.#record(id, { on: false }, 'sensor')
          }
        this.#checkpoint()
      }
    }
    this.#checkpoint()
  }

  /** A new session starts with unknown observations, never simulation values. */
  connect(readableIds: readonly string[]): number {
    if (!readableIds.every((id) => this.#specs.has(id))) throw new Error('Unknown device in Live allowlist')
    this.disableControl()
    this.#peers.clear()
    this.#live = { time: 0, hour: 12, weather: 'clear', values: new Map(), distance: new Map() }
    for (const id of readableIds) {
      this.#peers.set(id, { seq: -1, time: 0, received: 0 })
      this.#live.values.set(id, unavailable)
    }
    this.#connected = true
    this.#restartHistory()
    return ++this.#epoch
  }
  isConnected(epoch: number) {
    return this.#connected && this.#epoch === epoch
  }
  kind(id: string) {
    return this.#specs.get(id)?.kind
  }
  #expired(peer: Peer, ms: number) {
    return this.now - peer.time >= this.#staleAfter || ms - peer.received >= this.#staleAfter * 1000
  }
  /** Pass the generation returned by connect() to reject late callbacks from a previous connection. */
  ingest(id: string, patch: TwinState, seq: number, generation = this.#epoch): boolean {
    const peer = this.#peers.get(id)
    if (
      !peer ||
      !this.#connected ||
      generation !== this.#epoch ||
      !Number.isSafeInteger(seq) ||
      seq <= peer.seq
    )
      return false
    const incoming = clean(this.#specs.get(id)!.kind, patch)
    if (!incoming) return false
    const before = this.#current.values.get(id)!
    if (
      incoming.available !== false &&
      !before.available &&
      !Object.keys(incoming).some((k) => k !== 'available')
    )
      return false
    const expired = peer.seq >= 0 && this.#expired(peer, this.#clock())
    if (this.#allowed.has(id) && (expired || incoming.available === false)) this.disableControl()
    peer.seq = seq
    peer.time = this.now
    peer.received = this.#clock()
    const value = { available: true, ...incoming }
    const changed = !Object.entries(value).every(([k, v]) => before[k as keyof TwinState] === v)
    if (this.#ticket?.command.id === id) {
      if (expired || changed) this.#ticket = undefined
      else this.#ticket.seq = seq
    }
    if (changed) this.#record(id, value, 'live')
    return true
  }
  disconnect() {
    this.disableControl()
    this.#connected = false
    for (const id of this.#peers.keys()) {
      if (this.#live?.values.get(id)?.available) this.#record(id, unavailable, 'disconnect')
    }
    this.#peers.clear()
  }
  /** Drop private history and return to the independent virtual state. */
  simulate() {
    if (!this.#live) return this.resume()
    this.disconnect()
    this.#live = undefined
    this.#restartHistory()
  }

  enableControl(allowedLights: readonly string[], send: Send): boolean {
    this.disableControl()
    if (this.#view || !this.#connected || !allowedLights.length || typeof send !== 'function') return false
    if (!allowedLights.every((id) => this.#specs.get(id)?.kind === 'light' && this.#peers.has(id))) return false
    this.#allowed = new Set(allowedLights)
    this.#send = send
    return true
  }
  disableControl() {
    this.#ticket = undefined
    this.#send = undefined
    this.#allowed.clear()
  }
  #writable(id: string, on: boolean) {
    const p = this.#peers.get(id),
      state = this.read(id)
    return (
      !this.#sending &&
      this.mode === 'control' &&
      this.#allowed.has(id) &&
      typeof on === 'boolean' &&
      !!p &&
      !this.#expired(p, this.#clock()) &&
      state?.available &&
      typeof state.on === 'boolean' &&
      state.on !== on
    )
  }
  /** No queued actions. One user confirmation authorises one call only. */
  request(id: string, on: boolean): string | undefined {
    this.#ticket = undefined
    if (!this.#writable(id, on)) return
    const requestId = 'l5-' + ++serial + '-' + Math.floor(this.#clock())
    this.#ticket = {
      command: Object.freeze({ id, on, requestId }),
      ms: this.#clock(),
      time: this.now,
      seq: this.#peers.get(id)!.seq,
    }
    return requestId
  }
  cancel() {
    this.#ticket = undefined
  }
  /** A true result confirms transport only. Display only observations from ingest(). */
  async confirm(requestId: string): Promise<boolean> {
    const ticket = this.#ticket
    this.#ticket = undefined
    if (!ticket || requestId !== ticket.command.requestId || !this.#send) return false
    const { id, on } = ticket.command
    if (
      this.now - ticket.time >= 15 ||
      this.#clock() - ticket.ms >= 15000 ||
      !this.#writable(id, on) ||
      ticket.seq !== this.#peers.get(id)?.seq
    )
      return false
    this.#sending = true
    try {
      await this.#send(ticket.command)
      return true
    } catch {
      return false
    } finally {
      this.#sending = false
    }
  }
}

export interface TwinHistoryEvent {
  /** Elapsed seconds since the start of this private recording. */
  time: number
  id: string
  patch: TwinState
}

/** Read-only import of a single day's explicitly normalised observations. */
export function reviewTwinHistory(
  devices: TwinDevice[],
  records: TwinHistoryEvent[],
  end = records.at(-1)?.time ?? 0,
) {
  if (!Number.isFinite(end) || end < 0 || end > 86400 || records.length > 36000) {
    throw new RangeError('Twin history supports one day and 36000 observations')
  }
  const twin = new DigitalTwin(devices, { staleAfter: 86401, clock: () => 0 })
  const epoch = twin.connect(devices.map((d) => d.id))
  for (const [seq, row] of records.entries()) {
    if (!Number.isFinite(row.time) || row.time < twin.now || row.time > end)
      throw new RangeError('Invalid twin history order')
    twin.step(row.time - twin.now)
    if (!twin.ingest(row.id, row.patch, seq, epoch)) throw new Error('Invalid twin history observation')
  }
  twin.step(end - twin.now)
  if (twin.firstTime > 0)
    throw new RangeError('Too many checkpoints. Split this recording into shorter segments.')
  twin.seek(0)
  return Object.freeze({
    end,
    get seconds() {
      return twin.seconds
    },
    read: (id: string) => twin.read(id),
    seek: (time: number) => twin.seek(time),
    timeline: (limit?: number) => twin.timeline(limit),
  })
}
