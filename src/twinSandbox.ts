import { DigitalTwin, type TwinOptions, type TwinRecord } from './twin.js'
import type { TwinDevice, TwinState } from './twinState.js'

type Condition = {
  id: string
  field: Exclude<keyof TwinState, 'at'>
  op?: 'eq' | 'lt' | 'gt'
  value: string | number | boolean
}
export interface SandboxEvent {
  time: number
  id: string
  patch: TwinState
}
export interface SandboxRule {
  name: string
  /** All conditions, including optional local time range, must hold. */
  when: Condition[]
  /** Start inclusive, end exclusive. [22,6] wraps around midnight. */
  hours?: [number, number]
  /** Delay in virtual seconds. A false condition cancels it. */
  hold?: number
  then: { id: string; patch: TwinState }[]
}
export interface SandboxResult {
  states: Map<string, Readonly<TwinState>>
  timeline: TwinRecord[]
  fired: { name: string; time: number }[]
}

function matches(t: DigitalTwin, rule: SandboxRule) {
  if (rule.hours) {
    const [start, end] = rule.hours
    if (start < end ? t.hour < start || t.hour >= end : t.hour >= end && t.hour < start) return false
  }
  return rule.when.every(({ id, field, op, value }) => {
    const s = t.read(id)
    if (!s || (!s.available && field !== 'available')) return false
    const actual = s[field]
    if (op === 'lt' || op === 'gt') {
      return (
        typeof actual === 'number' &&
        typeof value === 'number' &&
        (op === 'lt' ? actual < value : actual > value)
      )
    }
    return actual === value
  })
}

/** Simulate a closed declarative subset. No live instance, code or command transport is accepted. */
export function runSandbox(input: {
  devices: TwinDevice[]
  rules: SandboxRule[]
  events: SandboxEvent[]
  until: number
  settings?: Pick<TwinOptions, 'route' | 'hour' | 'weather'>
}): SandboxResult {
  const { devices, rules, until, settings } = input
  if (!Number.isFinite(until) || until < 0 || until > 86400)
    throw new RangeError('Sandbox duration must be 0..86400 seconds')
  const t = new DigitalTwin(devices, {
    route: settings?.route,
    hour: settings?.hour,
    weather: settings?.weather,
  })
  const events = input.events.slice().sort((a, b) => a.time - b.time)
  for (const e of events)
    if (!Number.isFinite(e.time) || e.time < 0 || e.time > until) throw new Error('Invalid event time')
  for (const rule of rules) {
    if (
      !Number.isFinite(rule.hold ?? 0) ||
      (rule.hold ?? 0) < 0 ||
      !rule.when.length ||
      rule.hours?.some((hour) => !Number.isFinite(hour) || hour < 0 || hour > 24) ||
      rule.when.some((c) => !t.read(c.id)) ||
      rule.then.some((a) => !t.read(a.id))
    )
      throw new Error('Invalid sandbox rule')
  }
  const fired: SandboxResult['fired'] = []
  const pending = new Map<SandboxRule, number>()
  let index = 0
  for (;;) {
    while (index < events.length && events[index].time === t.now) {
      const e = events[index++]
      if (!t.set(e.id, e.patch)) throw new Error('Invalid sandbox observation for ' + e.id)
    }
    // Evaluate observations before timers at equal times. Each rule fires once per true edge.
    let changed = true
    let passes = 0
    while (changed) {
      if (++passes > rules.length + 1 || fired.length > 4096) throw new Error('Sandbox automation loop')
      changed = false
      const due: SandboxRule[] = []
      for (const rule of rules) {
        if (!matches(t, rule)) {
          pending.delete(rule)
          continue
        }
        if (!pending.has(rule)) pending.set(rule, t.now + (rule.hold ?? 0))
        if (pending.get(rule)! > t.now) continue
        pending.set(rule, Infinity)
        due.push(rule)
      }
      // Evaluate all guards against the same snapshot before executing a batch.
      for (const rule of due) {
        for (const action of rule.then) {
          if (!t.set(action.id, action.patch)) throw new Error('Invalid sandbox action for ' + action.id)
        }
        fired.push({ name: rule.name, time: t.now })
        changed = true
      }
    }
    if (t.now >= until) break
    let next = Math.min(until, events[index]?.time ?? Infinity)
    for (const when of pending.values()) next = Math.min(next, when)
    t.step(next - t.now)
  }
  return { fired, timeline: t.timeline(), states: new Map(devices.map((d) => [d.id, t.read(d.id)!])) }
}

export function sandboxExamples() {
  const devices: TwinDevice[] = [
    { id: 'occupancy', room: 'hall', kind: 'presence' },
    { id: 'nightlight', room: 'hall', kind: 'light' },
    { id: 'daylight', room: 'hall', kind: 'lux', state: { lux: 2 } },
  ]
  const rules: SandboxRule[] = [
    {
      name: 'Ночная подсветка',
      hours: [22, 6],
      when: [
        { id: 'occupancy', field: 'on', value: true },
        { id: 'daylight', field: 'lux', op: 'lt', value: 12 },
      ],
      then: [{ id: 'nightlight', patch: { on: true, brightness: 10 } }],
    },
    {
      name: 'Проход свободен',
      when: [{ id: 'occupancy', field: 'on', value: false }],
      hold: 20,
      then: [{ id: 'nightlight', patch: { on: false } }],
    },
    {
      name: 'Резервный свет',
      when: [{ id: 'occupancy', field: 'available', value: false }],
      then: [{ id: 'nightlight', patch: { on: true, brightness: 25 } }],
    },
  ]
  const entering = { time: 0, id: 'occupancy', patch: { on: true } }
  const leaving = { time: 4, id: 'occupancy', patch: { on: false } }
  const check = (name: string, expected: string, hour: number, events: SandboxEvent[], until = 30) => {
    const { states } = runSandbox({ devices, rules, events, until, settings: { hour } })
    const lamp = states.get('nightlight')!
    const actual = lamp.on ? lamp.brightness + '%' : 'Выкл.'
    return { name, ok: actual === expected, actual, expected }
  }
  return [
    check('Ночью в коридоре', '10%', 3, [entering]),
    check('При дневном свете', 'Выкл.', 12, [entering, { time: 0, id: 'daylight', patch: { lux: 480 } }]),
    check('Через 10 с после ухода', '10%', 3, [entering, leaving], 14),
    check('Возврат до отключения', '10%', 3, [entering, leaving, { ...entering, time: 17 }]),
    check('Через 20 с после ухода', 'Выкл.', 3, [entering, leaving], 24),
    check('Датчик недоступен', '25%', 3, [entering, { time: 6, id: 'occupancy', patch: { available: false } }]),
  ]
}
