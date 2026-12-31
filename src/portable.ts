import type { Plan, Prop } from './types.js'
import { catalog } from './collection.js'
import { stationKinds } from './furniture.js'
import { validate } from './validate.js'

/** Treat imports as data, including an offline LOFT5 document. No DOM parsing,
 * page resource fetches, external references or scripts are needed. */
export function readPlan(raw: string): Plan {
  let text = raw.trim()
  if (text.startsWith('<')) {
    const match = text.match(/<script\b[^>]*\sid=["']plan["'][^>]*>(.*?)<\/script>/is)
    if (!match) throw Error('Expected a LOFT5 HTML export with embedded plan')
    text = match[1]
  }
  const data = JSON.parse(text)
  const scale = data?.units === 'mm' ? 1000 : data?.units === 'cm' ? 100 : 1
  if (scale !== 1) {
    for (const a of [
      data.spawn,
      ...['partitions', 'columns', 'decks', 'lifts'].flatMap((k) =>
        Array.isArray(data.architecture?.[k]) ? data.architecture[k] : [],
      ),
      ...['rooms', 'doors', 'objects', 'windows', 'props'].flatMap((k) =>
        Array.isArray(data[k]) ? data[k] : [],
      ),
    ]) {
      if (!a || typeof a !== 'object') continue
      for (const k of ['at', 'size'])
        if (Array.isArray(a[k])) a[k] = a[k].map((x: unknown) => (typeof x === 'number' ? x / scale : x))
      for (const field of ['outline', 'points'])
        if (Array.isArray(a[field])) {
          for (const pt of a[field])
            if (Array.isArray(pt))
              for (let j = 0; j < pt.length; j++) if (typeof pt[j] === 'number') pt[j] /= scale
        }
      for (const key of ['width', 'rise', 'shoulder'])
        if (typeof a.arch?.[key] === 'number') a.arch[key] /= scale
      for (const k of ['width', 'top', 'base', 'radius', 'thickness', 'y', 'offset', 'height', 'sill'])
        if (typeof a[k] === 'number') a[k] /= scale
    }
    if (typeof data.height === 'number') data.height /= scale
    data.units = 'm'
  }
  const issues = validate(data)
  if (issues.length)
    throw Object.assign(Error('Invalid plan · ' + issues[0].path + ' · ' + issues[0].message), { issues })
  return data
}

export type Ambience = { hour: number; weather: 'clear' | 'rain' | 'snow' }

export function readAmbience(data: unknown): Ambience | undefined {
  if (!data || typeof data !== 'object') return
  const { hour, weather } = data as Partial<Ambience>
  if (typeof hour !== 'number' || !Number.isFinite(hour) || hour < 0 || hour > 24) return
  if (weather !== 'clear' && weather !== 'rain' && weather !== 'snow') return
  return { hour: hour === 24 ? 0 : hour, weather }
}

export function readWalk(raw: string) {
  const plan = readPlan(raw)
  if (!raw.trimStart().startsWith('<')) return { plan }
  const embedded = raw.match(/<script\b[^>]*\sid=["']start["'][^>]*>(.*?)<\/script>/is)
  if (!embedded) return { plan }
  try {
    return { plan, start: readAmbience(JSON.parse(embedded[1])) }
  } catch {
    // Older files may not have valid startup settings. Retain the geometry.
    return { plan }
  }
}

function keep<T extends object, K extends keyof T>(source: T, keys: K[]) {
  return Object.fromEntries(keys.filter((k) => Object.hasOwn(source, k)).map((k) => [k, source[k]])) as Pick<
    T,
    K
  >
}

function cleanComponents(src: Prop['components']) {
  if (!src) return
  const spec: NonNullable<Prop['components']> = {}
  for (const [k, v] of Object.entries(src)) {
    if (k === 'LiquidContainer' && v && typeof v === 'object') {
      const liquid = v as Record<string, unknown>,
        cfg: Record<string, unknown> = {}
      for (const key of ['volumeML', 'capacityML'])
        if (typeof liquid[key] === 'number') cfg[key] = liquid[key]
      if (typeof liquid.liquid === 'string' && ['coffee', 'water', 'tea', 'juice'].includes(liquid.liquid))
        cfg.liquid = liquid.liquid
      if (typeof liquid.sealed === 'boolean') cfg.sealed = liquid.sealed
      spec[k] = cfg
    } else if (k === 'Breakable' && v && typeof v === 'object' && 'speed' in v && typeof v.speed === 'number')
      spec[k] = { speed: v.speed }
    else if (
      [
        'Breakable',
        'LiquidContainer',
        'Powered',
        'Flammable',
        'Readable',
        'Grabbable',
        'Storage',
        'Switchable',
        'Deformable',
        'Sittable',
        'Openable',
      ].includes(k)
    )
      spec[k] = !!v
  }
  return spec
}

// Build a fresh project through an allow list. A shareable copy still reveals
// the dimensions and arrangement. The editable JSON is intentionally lossless.
export function portablePlan(p: Plan): Plan {
  const assets = new Set([...catalog.map((s) => s.asset), ...stationKinds.map((k) => 'appliance.' + k)])
  const names = new Map(p.rooms.map((r, i) => [r.id, 'room-' + (i + 1)]))
  const result: Plan = {
    version: 1,
    units: 'm',
    height: p.height,
    spawn: keep(p.spawn, ['at', 'yaw', 'pitch']),
    rooms: p.rooms.map((r) => ({
      id: names.get(r.id)!,
      ...keep(r, ['at', 'outline', 'size', 'wall', 'floor', 'floorType']),
    })),
    doors: p.doors.map((d, i) => ({
      id: 'door-' + (i + 1),
      ...keep(d, ['at', 'width', 'open']),
      between: [names.get(d.between[0])!, names.get(d.between[1])!],
    })),
    windows: p.windows?.map((w, i) => ({
      id: 'window-' + (i + 1),
      room: names.get(w.room)!,
      ...keep(w, ['side', 'offset', 'width', 'sill', 'height']),
    })),
    objects: p.objects.map((o, i) => ({
      id: 'object-' + (i + 1),
      asset: o.asset && assets.has(o.asset) ? o.asset : undefined,
      ...keep(o, [
        'type',
        'base',
        'at',
        'size',
        'yaw',
        'color',
        'on',
        'climbable',
        'railings',
        'material',
        'pillows',
        'blanket',
        'wear',
      ]),
    })),
    props: p.props?.map((o, i) => ({
      id: 'prop-' + (i + 1),
      ...keep(o, ['at', 'size', 'y', 'mass', 'color', 'material', 'friction', 'bounce', 'kind']),
      components: cleanComponents(o.components),
    })),
    ...keep(p, ['clutter', 'seed']),
  }
  if (p.architecture)
    result.architecture = {
      decks: p.architecture.decks?.map((v) => keep(v, ['at', 'size', 'top', 'thickness', 'color'])),
      columns: p.architecture.columns?.map((v) => keep(v, ['at', 'radius', 'base', 'height', 'color'])),
      partitions: p.architecture.partitions?.map((v) => ({
        ...keep(v, ['points', 'base', 'width', 'height', 'color', 'rail']),
        arch: v.arch ? keep(v.arch, ['width', 'rise', 'shoulder']) : undefined,
      })),
      lifts: p.architecture.lifts?.map((v, i) => ({
        ...keep(v, ['at', 'size', 'top', 'color']),
        id: 'lift-' + (i + 1),
      })),
    }
  if (p.style === 'residence') result.style = p.style
  return readPlan(JSON.stringify(result))
}

export function asPlayer(shell: string, plan: Plan, hour = 15.5, weather = 'clear') {
  if (!shell.includes('__PLAN_DATA__')) throw Error('Missing HTML player')
  const settings = {
    hour: Number.isFinite(hour) ? Math.min(24, Math.max(0, hour)) : 15.5,
    weather: ['clear', 'rain', 'snow'].includes(weather) ? weather : 'clear',
  }
  return shell
    .replace(
      '<!--SETTINGS-->',
      () => '<script type="application/json" id="start">' + JSON.stringify(settings) + '</script>',
    )
    .replace('__PLAN_DATA__', () => JSON.stringify(plan).replaceAll('<', '\\u003c'))
}
