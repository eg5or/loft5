import type { Plan, XZ, Furniture, Prop } from './types.js'
import { catalog } from './collection.js'
import { propSpecs } from './edit-props.js'
import { components, loose, stationKinds } from './furniture.js'
import { materials } from './finishes.js'
import { validate } from './validate.js'

const sizes: Record<(typeof stationKinds)[number], Furniture['size']> = {
  fridge: [0.8, 1.91, 0.72],
  tv: [1.65, 1.36, 0.45],
  monitor: [0.72, 0.52, 0.24],
  tablet: [0.24, 0.17, 0.08],
  computer: [0.85, 0.57, 0.45],
  phone: [0.08, 0.16, 0.03],
  speaker: [0.24, 0.38, 0.24],
  printer: [0.58, 0.65, 0.56],
  coffee: [0.36, 0.38, 0.39],
  panel: [0.45, 0.29, 0.06],
  lift: [1.35, 2.1, 1.35],
  fan: [0.43, 0.88, 0.36],
}
const appliances = stationKinds.map((k) => ({
  asset: 'appliance.' + k,
  name: k,
  type: 'box' as const,
  size: sizes[k],
}))
const templates = new Map<
  string,
  (Omit<Furniture, 'at' | 'id'> | Omit<Prop, 'at' | 'id'>) & { name: string }
>([
  ...[...catalog, ...appliances].map((x) => [x.asset, x] as const),
  ...propSpecs.map((x) => ['prop.' + x.kind, x] as const),
])

/** A fresh instance, never someone else's persisted device state. */
export function instantiate(asset: string, id: string, at: XZ): Furniture | Prop {
  const entry = templates.get(asset)
  if (!entry) throw Error('Unknown asset ' + asset)
  if (
    typeof id !== 'string' ||
    !id.trim() ||
    !Array.isArray(at) ||
    at.length !== 2 ||
    !at.every(Number.isFinite)
  )
    throw Error('Expected an id and position in metres')
  const { name, ...template } = structuredClone(entry)
  return { ...template, id, at: [...at] }
}
export function inventory(group = '') {
  return [...templates]
    .filter(([key]) => !group || key === group || key.startsWith(group + '.'))
    .map(([asset, spec]) => {
      const instance = instantiate(asset, 'preview', [0, 0]),
        portable = 'kind' in instance
      return {
        asset,
        name: spec.name,
        size: [...instance.size],
        units: 'm',
        collision: 'box',
        source: 'LOFT5 procedural',
        license: 'UNLICENSED',
        scope: 'bundled',
        actions: components(instance),
        ...(portable ? { mass: loose(instance).mass, grip: instance.kind } : { fixed: true }),
      }
    })
}

/** Safe for a compact agent response. Do not copy arbitrary metadata to the report. */
export function audit(plan: Plan) {
  const errors = validate(plan),
    warnings: { id: string; reason: string }[] = []
  if (errors.length) return { ok: false, errors, warnings }
  const resources = new Set<string>()
  for (const o of plan.objects) {
    if (!o.asset) continue
    resources.add(o.asset)
    const spec = templates.get(o.asset)
    if (!spec || !('type' in spec) || spec.type !== o.type)
      warnings.push({ id: o.id, reason: 'custom-or-unknown-model' })
    else if (o.size.some((n, i) => n / spec.size[i] > 2.5 || n / spec.size[i] < 0.32))
      warnings.push({ id: o.id, reason: 'check-proportions' })
  }
  for (const p of plan.props ?? []) resources.add('prop.' + p.kind)
  return {
    ok: true,
    errors,
    warnings,
    resources: [...resources].sort(),
    finishes: [
      ...new Set([...plan.objects, ...(plan.props ?? [])].map((x) => x.material).filter(Boolean)),
    ].sort(),
    proceduralMaterials: materials.length,
  }
}
