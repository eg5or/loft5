import type { Bounds } from './layout.js'
import type { XZ, Room, Plan } from './types.js'

type Finish = { color?: string }
type Rise = Finish & { base?: number; height?: number }
interface Deck extends Finish {
  at: XZ
  size: XZ
  top: number
  thickness?: number
}
interface Lift extends Finish {
  id: string
  at: XZ
  size: XZ
  top: number
}
interface Partition extends Rise {
  points: XZ[]
  width?: number
  rail?: boolean
  arch?: { width: number; shoulder: number; rise: number }
}
interface Column extends Rise {
  at: XZ
  radius: number
}
export interface Architecture {
  decks?: Deck[]
  partitions?: Partition[]
  columns?: Column[]
  lifts?: Lift[]
}

/** Sample a circular arc in plan coordinates. Angles turn clockwise from +X. */
export function arcPoints([x, z]: XZ, radius: number, start: number, end: number, segments = 16): XZ[] {
  if (
    ![x, z, radius, start, end].every(Number.isFinite) ||
    radius <= 0 ||
    !Number.isInteger(segments) ||
    segments < 1 ||
    segments > 255
  )
    throw RangeError('Invalid circular arc')
  return Array.from({ length: segments + 1 }, (_, i) => {
    const a = ((start + ((end - start) * i) / segments) * Math.PI) / 180
    return [x + radius * Math.cos(a), z + radius * Math.sin(a)]
  })
}

const eps = 1e-7
export function area(v: XZ[]) {
  let total = 0
  for (let i = 0; i < v.length; i++) {
    const [x, z] = v[i],
      [u, w] = v[(i + 1) % v.length]
    total += x * w - z * u
  }
  return total * 0.5
}
function orientation(a: XZ, b: XZ, c: XZ) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}
function between(a: XZ, b: XZ, x: number, z: number) {
  return (
    x >= Math.min(a[0], b[0]) - eps &&
    x <= Math.max(a[0], b[0]) + eps &&
    z >= Math.min(a[1], b[1]) - eps &&
    z <= Math.max(a[1], b[1]) + eps
  )
}
function crosses(a: XZ, b: XZ, c: XZ, d: XZ) {
  const x = orientation(a, b, c),
    y = orientation(a, b, d),
    u = orientation(c, d, a),
    v = orientation(c, d, b)
  return (
    (x * y < 0 && u * v < 0) ||
    (Math.abs(x) < eps && between(a, b, ...c)) ||
    (Math.abs(y) < eps && between(a, b, ...d)) ||
    (Math.abs(u) < eps && between(c, d, ...a)) ||
    (Math.abs(v) < eps && between(c, d, ...b))
  )
}
const finite = (n: unknown, min = -10000, max = 10000): n is number =>
  typeof n === 'number' && n >= min && n <= max
const xy = (p: unknown): p is XZ => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1])
export function validOutline(r: Room) {
  const p = r.outline
  if (p === undefined) return true
  if (!Array.isArray(p) || p.length < 3 || p.length > 256 || ![...p].every(xy) || Math.abs(area(p)) < 0.1)
    return false
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length],
      c = p[(i + 2) % p.length]
    if (
      !between(r.at, [r.at[0] + r.size[0], r.at[1] + r.size[1]], ...a) ||
      Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.03
    )
      return false
    if (
      Math.abs(orientation(a, b, c)) < eps &&
      (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0
    )
      return false
    for (let j = i + 2; j < p.length; j++)
      if (!(i === 0 && j === p.length - 1) && crosses(a, b, p[j], p[(j + 1) % p.length])) return false
  }
  return true
}

/** Inclusive polygon, including a rectangular footprint. Clip edges to the
 * open rectangle so a reentrant notch cannot slip between its corners. */
export function enclosed(p: XZ[], x: number, z: number, w = 0, d = 0) {
  let odd = false,
    edge = false
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length],
      dx = b[0] - a[0],
      dz = b[1] - a[1]
    if (a[1] > z !== b[1] > z && x < a[0] + (dx * (z - a[1])) / dz) odd = !odd
    if (Math.abs(dx * (z - a[1]) - dz * (x - a[0])) < eps && between(a, b, x, z)) edge = true
    if (w > 0 && d > 0) {
      let lo = 0,
        hi = 1
      function trim(u: number, du: number, r: number) {
        if (Math.abs(du) < eps) return Math.abs(u) < r - eps
        const l = (-r + eps - u) / du,
          h = (r - eps - u) / du
        lo = Math.max(lo, Math.min(l, h))
        hi = Math.min(hi, Math.max(l, h))
        return lo < hi
      }
      if (trim(a[0] - x, dx, w) && trim(a[1] - z, dz, d)) return false
    }
  }
  return edge || odd
}
// Return the actual supporting segment, which may end before a room's bounding box.
export function edgeSpan(r: Room, axis: number, edge: number, lo: number, hi: number): XZ | undefined {
  if (!r.outline) return [r.at[axis], r.at[axis] + r.size[axis]]
  const p = r.outline,
    k = 1 - axis
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length]
    if (Math.abs(a[k] - edge) >= eps || Math.abs(b[k] - edge) >= eps) continue
    const l = Math.min(a[axis], b[axis]),
      h = Math.max(a[axis], b[axis])
    if (l <= lo + eps && h >= hi - eps) return [l, h]
  }
}

export function fitsEdge(r: Room, axis: number, edge: number, lo: number, hi: number) {
  return !!edgeSpan(r, axis, edge, lo, hi)
}

export interface Piece extends Bounds {
  kind: 'panel' | 'rail' | 'column' | 'deck' | 'lift' | 'arch' | 'guard'
  base: number
  top: number
  yaw: number
  color: string
}
export function segment(a: XZ, b: XZ, width: number, offset = 0) {
  const u = b[0] - a[0],
    v = b[1] - a[1],
    length = Math.hypot(u, v)
  return {
    x: (a[0] + b[0]) / 2 - (v / length) * offset,
    z: (a[1] + b[1]) / 2 + (u / length) * offset,
    width: length,
    depth: width,
    yaw: Math.atan2(-v, u),
    angle: Math.atan2(-v, u),
  }
}

export function sections(spec: Architecture | undefined, height: number) {
  const pieces: Piece[] = []
  for (const d of spec?.decks ?? []) {
    pieces.push({
      kind: 'deck',
      x: d.at[0],
      z: d.at[1],
      width: d.size[0],
      depth: d.size[1],
      yaw: 0,
      base: d.top - (d.thickness ?? Math.min(d.top, 0.16)),
      top: d.top,
      color: d.color ?? '#846249',
    })
  }
  for (const p of spec?.columns ?? []) {
    const base = p.base ?? 0
    pieces.push({
      kind: 'column',
      x: p.at[0],
      z: p.at[1],
      width: p.radius * 2,
      depth: p.radius * 2,
      yaw: 0,
      base,
      top: base + (p.height ?? height - base),
      color: p.color ?? '#d9c8ac',
    })
  }
  for (const p of spec?.partitions ?? []) {
    const base = p.base ?? 0,
      top = base + (p.height ?? (p.rail ? 1.02 : height - base)),
      color = p.color ?? (p.rail ? '#392c25' : '#e5d6c3')
    for (let i = 1; i < p.points.length; i++) {
      const a = p.points[i - 1],
        b = p.points[i],
        s = segment(a, b, p.width ?? (p.rail ? 0.045 : 0.11))
      if (!p.arch) {
        pieces.push({ ...s, kind: p.rail ? 'rail' : 'panel', base, top, color })
        continue
      }
      const { width: w, shoulder, rise } = p.arch
      function add(center: number, width: number, from: number, kind: Piece['kind']) {
        pieces.push({
          ...s,
          x: s.x + Math.cos(s.yaw) * center,
          z: s.z - Math.sin(s.yaw) * center,
          width,
          kind,
          base: from,
          top,
          color,
        })
      }
      for (const sign of [-1, 1]) add((sign * (s.width + w)) / 4, (s.width - w) / 2, base, 'panel')
      // The vault is split along an ellipse. These narrow voussoirs are also
      // the rigid colliders so the opening and arch share one profile.
      const count = 40
      for (let j = 0; j < count; j++) {
        const s = ((j + 0.5) / count) * 2 - 1
        add(s * w * 0.5, w / count, base + shoulder + rise * Math.sqrt(1 - s * s), 'arch')
      }
    }
  }
  const lifts = (spec?.lifts ?? []).map((d) => {
    const platform: Piece = {
      kind: 'lift',
      x: d.at[0],
      z: d.at[1],
      width: d.size[0],
      depth: d.size[1],
      yaw: 0,
      base: -0.1,
      top: 0,
      color: d.color ?? '#7f573c',
    }
    pieces.push(platform)
    return { id: d.id, platform, max: d.top, target: 0, from: 0, time: 0, duration: 0 }
  })
  return { pieces, lifts }
}
/** Per-step collision zones beneath the continuous sloping handrail. */
export function stairGuards(plan: Plan) {
  const guards: Piece[] = []
  for (const o of plan.objects)
    if (o.type === 'stairs' && o.railings) {
      const [w, h, d] = o.size,
        n = Math.ceil(h / 0.18),
        yaw = (-(o.yaw ?? 0) * Math.PI) / 180
      for (let i = 0; i < n; i++)
        for (const side of [-1, 1]) {
          const x = side * (w / 2 - 0.039),
            z = d * (0.5 - (i + 0.5) / n),
            base = (o.base ?? 0) + (h * (i + 1)) / n
          guards.push({
            kind: 'guard',
            x: o.at[0] + x * Math.cos(yaw) + z * Math.sin(yaw),
            z: o.at[1] - x * Math.sin(yaw) + z * Math.cos(yaw),
            width: 0.063,
            depth: d / n,
            yaw,
            angle: yaw,
            base,
            top: base + 0.92,
            color: '#392c25',
          })
        }
    }
  return guards
}
export const onSlab = (b: Bounds, x: number, z: number, pad = 0) =>
  Math.abs(x - b.x) <= b.width / 2 - pad + eps && Math.abs(z - b.z) <= b.depth / 2 - pad + eps

/** AABB against a circle or a rotated rectangle, using the four separating axes. */
export function clashes(p: Piece, b: Bounds, base: number, top: number) {
  if (p.top <= base + eps || p.base >= top - eps) return false
  const x = b.x - p.x,
    z = b.z - p.z,
    w = b.width / 2,
    d = b.depth / 2,
    a = p.width / 2,
    h = p.depth / 2
  if (p.kind === 'column')
    return Math.hypot(Math.max(0, Math.abs(x) - w), Math.max(0, Math.abs(z) - d)) < a - eps
  const c = Math.cos(p.yaw),
    s = Math.sin(p.yaw),
    u = Math.abs(c),
    v = Math.abs(s)
  return (
    Math.abs(x) < w + a * u + h * v - eps &&
    Math.abs(z) < d + a * v + h * u - eps &&
    Math.abs(c * x - s * z) < a + w * u + d * v - eps &&
    Math.abs(s * x + c * z) < h + w * v + d * u - eps
  )
}

export function checkStructure(plan: Plan, ids: Set<string>, issue: (path: string, message: string) => void) {
  const spec = plan.architecture
  if (spec === undefined) return
  if (!spec || typeof spec !== 'object' || Array.isArray(spec))
    return issue('architecture', 'Expected structure object')
  function within([x, z]: XZ, w: number, d: number) {
    return plan.rooms.some(
      (r) =>
        between(r.at, [r.at[0] + r.size[0], r.at[1] + r.size[1]], x - w, z - d) &&
        between(r.at, [r.at[0] + r.size[0], r.at[1] + r.size[1]], x + w, z + d) &&
        (!r.outline || enclosed(r.outline, x, z, w, d)),
    )
  }
  let count = 0
  for (const key of ['partitions', 'columns', 'decks', 'lifts'] as const) {
    const arr = spec[key]
    if (arr === undefined) continue
    if (!Array.isArray(arr) || arr.length > 128) {
      issue('architecture.' + key, 'Expected up to 128 entries')
      continue
    }
    arr.forEach((v, i) => {
      const path = 'architecture.' + key + '[' + i + ']'
      const fail = () => issue(path, 'Invalid shape, dimensions or headroom')
      if (
        !v ||
        typeof v !== 'object' ||
        Array.isArray(v) ||
        (v.color !== undefined && (typeof v.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(v.color)))
      )
        return fail()
      if (key === 'decks' || key === 'lifts') {
        const s = v as Deck & Lift
        const thick = s.thickness
        if (
          !xy(s.at) ||
          !xy(s.size) ||
          Math.min(...s.size) < (key === 'decks' ? 0.04 : 0.8) ||
          !within(s.at, s.size[0] / 2, s.size[1] / 2) ||
          !finite(s.top, 0.02, plan.height - 1.8)
        )
          return fail()
        if (key === 'decks' && thick !== undefined && !finite(thick, 0.02, s.top)) return fail()
        if (key === 'lifts') {
          if (typeof s.id !== 'string' || !s.id.trim() || ids.has(s.id))
            return issue(path + '.id', 'Expected unique lift id')
          ids.add(s.id)
        }
      } else {
        const s = v as Column & Partition
        const base = s.base ?? 0
        if (!finite(base, 0, plan.height)) return fail()
        const h = s.height ?? (key === 'partitions' && s.rail ? 1.02 : plan.height - base)
        if (!finite(h, 0.03, plan.height - base + eps)) return fail()
        if (key === 'columns') {
          if (!xy(s.at) || !finite(s.radius, 0.02, 10) || !within(s.at, s.radius, s.radius)) return fail()
        } else {
          if (
            !Array.isArray(s.points) ||
            s.points.length < 2 ||
            s.points.length > 256 ||
            ![...s.points].every(xy) ||
            !finite(s.width ?? 0.1, 0.02, 5) ||
            (s.rail !== undefined && typeof s.rail !== 'boolean')
          )
            return fail()
          count += s.points.length
          const p = s.points
          for (let j = 0; j < p.length; j++) {
            if (
              !within(p[j], 0, 0) ||
              (j > 0 && Math.hypot(p[j - 1][0] - p[j][0], p[j - 1][1] - p[j][1]) < 0.015)
            )
              return fail()
          }
          if (s.arch !== undefined) {
            const a = s.arch
            if (
              !a ||
              s.rail ||
              p.length !== 2 ||
              !finite(a.width, 0.65, Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) - 0.08) ||
              !finite(a.shoulder, 1.8, h) ||
              !finite(a.rise, 0.05, h - a.shoulder - 0.01)
            )
              return fail()
            count += 40
          }
        }
      }
    })
  }
  if (count > 4096) issue('architecture', 'Too many partition segments')
}
