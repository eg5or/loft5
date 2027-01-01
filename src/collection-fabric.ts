import * as T from 'three'
import { Batch, detail, walnut, ivory, clamp } from './collection-mesh.js'
import { finishCovers, printCover } from './textile.js'

type Cushion = {
  leather: boolean
  buttons: boolean
  phase: number
  arm?: boolean
  face?: 'seat' | 'back' | 'duvet' | 'headboard'
  anchors?: T.Vector3[]
}

const gaussian = (x: number) => Math.exp(-x * x)

// A crease pulled from the hem. The displaced filling forms two low
// shoulders flanking the narrower compression line. Vary their direction
// and length independently along the four cuts.
function gathers(along: number, across: number, phase: number) {
  const edge = 1 - Math.abs(across)
  const a = phase + 1.57 * Math.sign(across)
  const offset = along + edge * (0.32 * along + 0.19 * Math.cos(a))
  const pinch = (x: number) => (1 - 1.46 * x * x) * gaussian(x)
  return (
    pinch(9 * (offset + 0.54 + 0.18 * Math.sin(a))) * Math.exp(-3.5 * edge) +
    pinch(11 * (offset - 0.42 + 0.27 * Math.cos(a))) * Math.exp(-5 * edge) +
    0.64 * pinch(13 * (offset + 0.06 * Math.sin(a))) * Math.exp(-7 * edge)
  )
}

// Inset (in radii), height (in thicknesses) and local ambient visibility.
// The three close rings model the raised welt and the trough of its stitch.
// The reverse face is flat against the frame, so spend its vertices on the
// front panel instead. Each ring shares its edge with the preceding one.
const rolls = [
  [1, 0.402, 1],
  [0.55, 0.35, 0.93],
  [0.41, 0.337, 1.16],
  [0.36, 0.3, 0.47],
  [0.19, 0.253, 0.96],
  [0, -0.023, 1],
  [0.15, -0.314, 0.9],
  [0.63, -0.474, 0.73],
  [1.12, -0.5, 0.63],
]

export function saddlePad(w: number, h: number, d: number, cutStyle?: Cushion) {
  const { phase = 0, leather, buttons, arm, face, anchors } = cutStyle ?? {}
  const seat = face ? face === 'seat' || face === 'duvet' : !arm && h < d
  const quilt = face === 'duvet',
    head = face === 'headboard'
  const span = seat ? d : h,
    thick = seat ? h : d
  const radius = Math.min(w * 0.158, span * 0.175, thick * (quilt ? 0.25 : 0.356))
  const cols = quilt ? 26 : head || buttons ? 18 : arm || !cutStyle ? 10 : 14
  const rows = quilt ? 18 : head || arm || !cutStyle ? 6 : buttons ? 12 : 10
  const positions: number[] = [],
    colors: number[] = [],
    uv: number[] = [],
    indices: number[] = []
  const vertex = (i: number, j: number, ring: number) => {
    const u = (2 * i) / cols - 1,
      v = (2 * j) / rows - 1
    const [inset, height, welt] = rolls[ring]
    const rimU = 1 - u * u,
      rimV = 1 - v * v,
      rim = rimU * rimV
    const pull = gathers(u, v, phase) + gathers(v, u, phase + 3.18)
    const nap =
      0.48 * Math.sin(4.2 * u + 2.5 * v + phase) +
      0.34 * Math.cos(9 * v - 4.7 * u - phase) +
      0.18 * Math.sin(11 * u + 7 * v + 1.8 * phase)
    const corner = (u * v) ** 6
    // Cut the corners on the bias. Keep the outside of each panel within
    // the frame even where a wrinkle reaches the rolled side of the pad.
    const tuck = cutStyle ? (0.055 + 0.054 * nap + 0.071 * Math.max(0, pull)) * (1 - rim) : 0
    const edge = radius * (inset + 0.39 * corner + tuck)
    const x = u * (w * 0.5 - edge)
    let y = v * (span * 0.5 - edge)
    const faceWeight = T.MathUtils.smoothstep(height, -0.32, 0.39)
    const pressure = gaussian((u - 0.13 * Math.sin(phase)) * 1.91) * gaussian((v + 0.13) * 2.26)
    const crown = Math.pow(rim, 0.64)
    let loft = 0.019 * crown
    let recess = 0
    if (cutStyle) {
      // The centre of a seat retains the impression of a previous load.
      // A back has more filling in the lower third, under the lumbar curve.
      const fill = seat
        ? 0.205 * crown - 0.136 * pressure
        : 0.19 * crown + 0.068 * rimU * gaussian((v + 0.52) * 3.8) - 0.059 * pressure
      const gather = pull * (0.66 + 0.34 * T.MathUtils.smoothstep(rim, 0, 0.32))
      loft = fill + 0.033 * nap - (leather ? 0.056 : 0.076) * gather
      if (face === 'back') y -= radius * (0.086 - 0.075 * Math.sin(phase + 2.8 * u)) * ((1 + v) * 0.5) ** 2
      if (arm) loft = Math.min(0.095, loft * 0.54)
      if (head) {
        const channel = gaussian(3.9 * Math.sin(3 * Math.PI * u))
        recess = 0.34 * channel
        loft = 0.105 * (1 - channel) + 0.014 * nap
      }
      if (buttons) {
        // Three buttons on actual grid nodes. Pulls run diagonally into
        // the adjacent diamonds, terminating at the next button's field.
        const dx = i - cols / 2 - 6 * clamp(Math.round((i - cols / 2) / 6), -1, 1)
        const dy = j - rows / 2
        const dist = dx * dx + dy * dy
        const line = gaussian(1.58 * (Math.abs(dx) - Math.abs(dy)))
        recess = 0.78 * Math.exp(-0.88 * dist) + 0.22 * line * Math.exp(-0.132 * dist)
        loft -= 0.29 * recess
      }
      if (quilt) {
        // A turned-down fold at the head and a loosely quilted top. The
        // stitch lines wander with the fabric instead of a rigid grid.
        const seam = gaussian(2.6 * Math.sin(2.5 * Math.PI * u + 0.26 * nap))
        const cross = gaussian(2.9 * Math.sin(2 * Math.PI * v + 0.4 * u))
        const fold = v + 0.69 + 0.036 * Math.sin(4 * u + phase)
        recess = 0.18 * (seam + cross) + 0.32 * gaussian(10 * fold)
        loft = 0.15 * crown + 0.06 * nap - 0.095 * pull - 0.24 * recess + 0.16 * gaussian(9 * fold + 1.1)
        y += radius * 0.64 * Math.sin(3 * u + phase) * gaussian((v + 1) * 2.6)
      }
    }
    const z = thick * height + Math.min(thick, radius * 3.9) * loft * faceWeight
    const pos = positions.length / 3
    if (seat) positions.push(x, z, y)
    else positions.push(x, y, z)
    if (buttons && anchors && !ring && j === rows / 2 && Math.abs(i - cols / 2) % 6 === 0)
      anchors.push(new T.Vector3(x, y, z))

    // Wear lightens the dye along polished leather shoulders. Creases,
    // a low back and the gaps between neighbouring pads occlude the fill.
    const polish = leather ? 0.39 * gaussian((height - 0.29) * 5) : 0
    const contact = 1 - 0.32 * Math.exp(-9 * rimU) * (1 - faceWeight) - 0.34 * gaussian(4 * (v + 1))
    const under = seat
      ? 0.49 + 0.51 * T.MathUtils.smoothstep(height, -0.43, 0.196)
      : 0.77 + 0.23 * (0.5 + v * 0.5)
    const value =
      welt * contact * under * (1 - 0.69 * recess) *
      (1 + polish + (leather ? 0.17 : 0.067) * nap - 0.24 * clamp(pull, -0.3, 1) * faceWeight)
    colors.push(value, value * (1 + 0.23 * polish), value * (1 + 0.1 * polish))
    const roll = radius * (1 - inset) + thick * (0.402 - height)
    uv.push(x + u * roll + phase, y + v * roll)
    return pos
  }

  const tri = (a: number, b: number, c: number) => {
    if (seat) indices.push(a, c, b)
    else indices.push(a, b, c)
  }
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const k = vertex(i, j, 0)
      if (!i || !j) continue
      tri(k - cols - 2, k - cols - 1, k - 1)
      tri(k - 1, k - cols - 1, k)
    }
  const hem: [number, number][] = []
  for (let i = 0; i < cols; i++) hem.push([i, 0])
  for (let j = 0; j < rows; j++) hem.push([cols, j])
  for (let i = cols; i > 0; i--) hem.push([i, rows])
  for (let j = rows; j > 0; j--) hem.push([0, j])
  let prev = hem.map(([i, j]) => j * (cols + 1) + i)
  for (let ring = 1; ring < rolls.length; ring++) {
    const next = hem.map(([i, j]) => vertex(i, j, ring))
    for (let k = 0; k < hem.length; k++) {
      const l = (k + 1) % hem.length
      tri(prev[k], next[k], prev[l])
      tri(next[k], next[l], prev[l])
    }
    prev = next
  }
  const centre = vertex(cols / 2, rows / 2, rolls.length - 1)
  for (let k = 0; k < prev.length; k++) tri(prev[(k + 1) % prev.length], prev[k], centre)
  const shell = new T.BufferGeometry()
  shell.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  shell.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  if (cutStyle) shell.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  shell.setIndex(indices)
  shell.computeVertexNormals()
  return shell
}

// The fronts, backs and piping use the same seam samples. Uniform arc
// sampling would cut the cord across the corners and the top pinch.
export function makePillow(width: number, height: number, depth: number, phase: number, panel?: number) {
  const count = panel === undefined ? 14 : 12
  const size = Math.min(width, height)
  const cord = Math.min(0.0037, 0.009 * size)
  const shape = (x: number, y: number, side: number) => {
    const u = x * (1.22 - 0.22 * x * x),
      v = y * (1.22 - 0.22 * y * y)
    const rim = Math.max(0, (1 - u * u) * (1 - v * v))
    const pull = gathers(u, v, phase) + gathers(v, u, phase + 1.7)
    const tuck = gaussian((u - 0.26 * Math.cos(phase) - 0.2 * (1 - v)) * 4.7) * Math.exp(-3.9 * (1 - v))
    const low = gaussian((v + 0.63) * 2.9)
    const swell = 1 - 0.28 * pull - 0.43 * tuck + 0.18 * low + 0.095 * Math.sin(4 * u + phase + 2 * v)
    const z = side * depth * 0.5 * Math.pow(rim, 0.39) * swell
    const corner = (u * v) ** 6
    const p = new T.Vector3(
      width * 0.5 * (u * (0.945 + 0.037 * v * v - 0.051 * corner + 0.046 * low) + 0.052 * v * Math.sin(phase)),
      height * 0.5 * (v * (0.936 + 0.047 * u * u - 0.055 * corner) - 0.16 * tuck),
      z + depth * (0.072 * Math.sin(4 * u + phase + v) + 0.052 * Math.cos(v * 5.61 + u)),
    )
    const tone =
      (0.68 + 0.32 * T.MathUtils.smoothstep(v, -1, -0.5)) *
      (1 - 0.22 * pull - 0.22 * tuck) * (0.68 + 0.32 * T.MathUtils.smoothstep(rim, 0, 0.19))
    return { p, tone }
  }
  const panels = [-1, 1].map((side) => {
    const geo = new T.PlaneGeometry(1, 1, count, count)
    const { position: pos, uv } = geo.attributes
    const color = new T.BufferAttribute(new Float32Array(pos.count * 3), 3)
    for (let i = 0; i < pos.count; i++) {
      const x = 2 * (i % (count + 1)) / count - 1,
        y = 1 - 2 * Math.floor(i / (count + 1)) / count
      const { p, tone } = shape(x * side, y, side)
      pos.setXYZ(i, p.x, p.y, p.z)
      color.setXYZ(i, tone, tone, tone)
      if (panel === undefined) uv.setXY(i, phase + 0.5 * width * x, phase * 0.61 + 0.5 * height * y)
      else uv.setXY(i, 0.5 + 0.5 * x, 0.5 + 0.5 * y)
    }
    geo.setAttribute('color', color)
    if (panel !== undefined) printCover(geo, panel, false)
    geo.computeVertexNormals()
    return geo
  })
  const edge: T.Vector3[] = []
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < count; j++) {
      const k = (2 * j) / count - 1
      edge.push(shape([k, 1, -k, -1][i], [-1, k, 1, -k][i], 0).p)
    }
  const piping = new T.BufferGeometry()
  const pos: number[] = [],
    uv: number[] = [],
    idx: number[] = []
  const n = edge.length
  let length = 0
  for (let i = 0; i < n; i++) {
    const a = edge[(i + n - 1) % n],
      b = edge[i],
      c = edge[(i + 1) % n]
    const outward = new T.Vector3(c.y - a.y, a.x - c.x, 0).normalize()
    const cross = c.clone().sub(a).cross(outward).normalize()
    for (let j = 0; j < 4; j++) {
      const p = b.clone().addScaledVector(j % 2 ? cross : outward, j < 2 ? cord : -cord)
      pos.push(p.x, p.y, p.z)
      uv.push(length, j * cord)
      const k = i * 4 + j,
        m = i * 4 + ((j + 1) % 4)
      idx.push(k, m, (k + 4) % (4 * n), m, (m + 4) % (4 * n), (k + 4) % (4 * n))
    }
    length += c.distanceTo(b)
  }
  piping.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  piping.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  piping.setIndex(idx)
  if (panel !== undefined) printCover(piping, panel, true)
  piping.computeVertexNormals()
  return [...panels, piping]
}

// Parametric contact depression, in seat space. Only the occupied seat
// updates its buffer and updates stop once the pad has settled.
export function foam(b: Batch, covers: T.Mesh[] = []) {
  const { w, h, d } = b
  const parts = b.build()
  const pad = parts.get(b.o.material ?? 'boucle')
  if (!pad) return
  for (const mesh of [pad, ...covers]) {
    const p = mesh.geometry.attributes.position,
      n = mesh.geometry.attributes.normal
    const affect: number[] = [],
      rest: number[] = [],
      pressure: number[] = [],
      left: number[] = [],
      front: number[] = []
    const normals: number[] = []
    // Two seat-bone wells and a shallower thigh load; a small raised ring
    // displaces the filling. The gradient tilts each original welded normal.
    const sink = (x: number, z: number) => {
      const dz = z - d * 0.076
      const outer = (x / 0.32) ** 2 + (dz / 0.266) ** 2
      const wells = Math.exp(-((Math.abs(x) - 0.101) ** 2 / 0.0114 + (dz * dz) / 0.027))
      const thighs = Math.exp(-((Math.abs(x) - 0.111) ** 2 / 0.018 + (dz - 0.142) ** 2 / 0.033))
      return (
        Math.min(0.047, h * 0.051) *
        (0.48 * Math.exp(-outer) + 0.49 * wells + 0.29 * thighs - 0.15 * Math.exp(-0.78 * outer))
      )
    }
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i)
      const fade =
        T.MathUtils.smoothstep(y, h * 0.38, h * 0.493) *
        (1 - T.MathUtils.smoothstep(y, h * 0.56, h * 0.71)) *
        (1 - T.MathUtils.smoothstep(Math.abs(x) / w, 0.33, 0.41))
      if (!fade || Math.abs(z) > 0.51 * d || z < -0.162 * d) continue
      const depression = sink(x, z) * fade
      if (Math.abs(depression) < 0.00015) continue
      affect.push(i)
      rest.push(y)
      pressure.push(depression)
      normals.push(n.getX(i), n.getY(i), n.getZ(i))
      left.push(fade * (sink(x + 0.001, z) - sink(x - 0.001, z)) * 500)
      front.push(fade * (sink(x, z + 0.001) - sink(x, z - 0.001)) * 500)
    }
    if (!affect.length) continue
    let load = 0
    b.lib.steps.push((dt) => {
      const goal = Number(b.lib.world.seat === b.o.id)
      if (load === goal) return
      load = T.MathUtils.damp(load, goal, goal ? 10 : 6, dt)
      if (Math.abs(load - goal) < 0.002) load = goal
      for (let i = 0; i < affect.length; i++) {
        p.setY(affect[i], rest[i] - pressure[i] * load)
        const ny = normals[i * 3 + 1]
        const nx = normals[i * 3] + ny * left[i] * load,
          nz = normals[i * 3 + 2] + ny * front[i] * load
        const norm = load ? 1 / Math.max(0.000001, Math.sqrt(nx * nx + ny * ny + nz * nz)) : 1
        n.setXYZ(affect[i], nx * norm, ny * norm, nz * norm)
      }
      n.needsUpdate = p.needsUpdate = true
    })
  }
}

// Sample the actual triangles once during dressing. A small spatial grid
// keeps the work local to a fold, even on a long multi-seat sofa.
function upholstery(w: number, d: number, rest: number) {
  const size = 16
  const cells = Array.from({ length: size * size }, (): T.Triangle[] => [])
  const cell = (x: number, width: number) => clamp(Math.floor(size * (0.5 + x / width)), 0, size - 1)
  const ray = new T.Ray(new T.Vector3(), new T.Vector3(0, -1, 0))
  const hit = new T.Vector3()
  function add(g: T.BufferGeometry, x: number, y: number, z: number) {
    const p = g.attributes.position,
      idx = g.index!
    const pts = Array.from({ length: p.count }, (_, i) =>
      new T.Vector3(x + p.getX(i), y + p.getY(i), z + p.getZ(i)))
    for (let i = 0; i < idx.count; i += 3) {
      const t = new T.Triangle(pts[idx.getX(i)], pts[idx.getX(i + 1)], pts[idx.getX(i + 2)])
      const { a, b, c } = t
      if (t.getNormal(hit).y <= 0) continue
      const x0 = cell(Math.min(a.x, b.x, c.x), w),
        x1 = cell(Math.max(a.x, b.x, c.x), w)
      const z0 = cell(Math.min(a.z, b.z, c.z), d),
        z1 = cell(Math.max(a.z, b.z, c.z), d)
      for (let j = z0; j <= z1; j++)
        for (let k = x0; k <= x1; k++) cells[k + size * j].push(t)
    }
  }
  function height(x: number, z: number, fallback = rest) {
    let value = -Infinity
    ray.origin.set(x, rest * 2, z)
    for (const { a, b, c } of cells[cell(x, w) + size * cell(z, d)])
      if (ray.intersectTriangle(a, b, c, true, hit)) value = Math.max(value, hit.y)
    return value === -Infinity ? fallback : value
  }
  return { add, height }
}

type Height = (x: number, z: number) => number

// Compress rather than cut off a leaning cushion where it bears on the
// seat, headboard or arm. Transform the piping and both panels identically.
function lean(
  g: T.BufferGeometry, support: Height, half: number, rear: number,
  x: number, y: number, z: number, rx: number, ry: number, rz: number,
) {
  g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z)
  const p = g.attributes.position
  const soft = Math.min(0.04, half * 0.075)
  const lift = (v: number) => v >= soft ? v : soft * Math.exp(v / soft - 1)
  for (let i = 0; i < p.count; i++) {
    const u = Math.sign(p.getX(i)) * (half - lift(half - Math.abs(p.getX(i))))
    const v = rear + lift(p.getZ(i) - rear)
    const floor = support(u, v)
    p.setXYZ(i, u, floor + lift(p.getY(i) - floor), v)
  }
  g.computeVertexNormals()
}

// Bake soft contact where a loose cushion meets the seat and back, or
// the blanket hides the edge of a pad. No extra shadow meshes or lights.
function shadeContact(
  batch: Batch, key: string, x: number, y: number, z: number,
  width: number, height: number, depth: number, strength: number,
) {
  const panel = batch.bins.get(key)
  if (!panel) return
  const { p, c } = panel
  for (let i = 0; i < p.length; i += 3) {
    const dist = ((p[i] - x) / width) ** 2 + ((p[i + 1] - y) / height) ** 2 + ((p[i + 2] - z) / depth) ** 2
    if (dist > 4) continue
    const light = 1 - strength * Math.exp(-dist)
    c[i] *= light
    c[i + 1] *= light
    c[i + 2] *= light
  }
}

function throwCloth(b: Batch, base: Batch, bed: boolean, support: ReturnType<typeof upholstery>, half: number) {
  const { w, h, d } = b
  const width = bed ? w * 0.86 : Math.min(w * 0.211, half * 0.86)
  const x = bed ? 0 : Math.min(w * 0.273, half - 0.59 * width)
  const top = h * (bed ? 1.014 : 0.51)
  const lip = d * (bed ? 0.4945 : 0.4865)
  const r = Math.min(d * 0.072, top * (bed ? 0.065 : 0.196))
  const length = d * (bed ? 0.34 : 0.513)
  shadeContact(base, bed ? 'linen' : (b.o.material ?? 'boucle'), x, top, lip - 0.39 * length,
    width * 0.47, 0.28 * top, 0.69 * length, 0.68)
  const columns = bed ? 44 : 32
  const rows = 22
  const g = new T.PlaneGeometry(1, 1, columns, rows)
  const { position: p, uv } = g.attributes
  const tint = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  const phase = b.random() * Math.PI * 2
  // Lay the upper rows on the actual cushion and wrap the next six
  // around its lip. A hanging pleat grows deeper and narrower with drop.
  for (let i = 0; i < p.count; i++) {
    const row = Math.floor(i / (columns + 1))
    const u = uv.getX(i),
      v = row / rows
    const lap = Math.min(1, row / 10)
    const bend = clamp((row - 10) / 6, 0, 1) * Math.PI * 0.5
    const drop = Math.max(0, row - 16) / 6
    const slant = (u - 0.5) * 0.24 + 0.14 * Math.sin(4.1 * v + phase)
    const a = (bed ? 42 : 23) * u + 2.8 * v + phase + 1.8 * Math.sin(6 * u + 3 * v)
    const fold = 0.5 + 0.31 * Math.sin(a) + 0.12 * Math.cos(1.69 * a + v) + 0.07 * Math.cos(9 * u)
    const crest = gaussian(11 * (u - 0.61 + 0.19 * v + 0.04 * Math.cos(phase)))
    const hem = row === rows || row === 0 || !(i % (columns + 1)) || i % (columns + 1) === columns
    const drape =
      Math.min(0.06, r * (bed ? 1.47 : 0.73)) *
      (0.103 + fold ** 2 * (0.69 + drop * 0.47) + 0.49 * crest + (hem ? 0.085 : 0))
    const across = x + width * (u - 0.5 + 0.018 * Math.sin(10 * u + v) + 0.069 * (1 - v) * Math.cos(phase))
    const z = lip - r - (length - r) * (1 - lap) * (1 + slant)
    const base = Math.max(top - 0.13 * r, support.height(across, z))
    const tail = top * (0.61 + 0.086 * Math.cos(7.7 * u + phase) + 0.095 * (u - 0.5))
    const front = z + Math.sin(bend) * (r + drape)
    const wrap = base - r + Math.cos(bend) * (r + drape) - drop * (tail - r)
    const height = bend > 0 && front < lip
      ? Math.max(wrap, support.height(across, front, 0) + r * (bed ? 0.29 : 0.09))
      : wrap
    p.setXYZ(i, across, height, front)
    const occlusion = (0.61 + 0.43 * fold + 0.1 * crest) * (hem ? 1.16 : 1)
    tint.setXYZ(i, occlusion, occlusion, occlusion)
    // Arc length keeps the check size consistent across the fold.
    const run = (length - r) * lap + bend * r + drop * (top * 0.61 - r)
    const t = run / (length + top * 0.61 - r * (2 - Math.PI / 2))
    if (bed) uv.setXY(i, u * width, run)
    else uv.setXY(i, (262 + u * 244) / 512, (6 + t * 244) / 256)
  }
  g.setAttribute('color', tint)
  g.computeVertexNormals()
  // Pairs of twisted fringe yarn share a knot, with varying lengths.
  const row = (columns + 1) * rows
  const knots = bed ? 22 : 16
  const fiber = Math.min(0.0033, width / (knots * 9))
  for (let i = 0; i <= knots; i++) {
    const j = row + Math.round((i / knots) * columns)
    const u = p.getX(j),
      v = p.getY(j),
      z = p.getZ(j)
    const lean = 0.32 * Math.sin(0.7 * i + phase)
    for (const sign of [-1, 1]) {
      const length = Math.min(0.055, top * 0.135) * (0.79 + 0.36 * b.random())
      b.rod('wool', ivory, [u, v, z],
        [u + length * (lean + 0.102 * sign), v - length, z + 0.003 * sign], fiber, fiber * 0.46, 4)
    }
  }
  if (!bed) {
    // Fringe yarn is cut from undyed fabric, not the tartan.
    const strand = b.bins.get('wool')!.uv
    for (let i = 0; i < strand.length; i += 2) {
      strand[i] = 0.125
      strand[i + 1] = 0.25
    }
  }
  if (!bed && b.o.pillows) support.add(g, 0, 0, 0)
  b.add('wool', bed ? 0x8e573d : 0xffffff, g)
}

export function seating(b: Batch) {
  const { w, h, d, o } = b
  const base = o.material ?? 'boucle',
    tone = o.color ?? 0xdbcdb1
  const chairs = o.asset === 'chair.dine'
  const stool = o.asset === 'ottoman.round'
  const chester = o.asset === 'sofa.chesterfield'
  const lounge = o.asset === 'chair.cloud'
  const leather = base.startsWith('leather') || chester
  const edge = clamp(w * (lounge ? 0.115 : 0.078), 0.055, 0.174),
    deck = h * 0.51
  if (stool) {
    b.cylinder('walnut', walnut, 0, h * 0.05, 0, w * 0.41, h * 0.1)
    b.lathe(
      base,
      tone,
      0,
      h * 0.08,
      0,
      w * 0.5,
      h * 0.43,
      [
        [0, 0],
        [0.94, 0],
        [1, 0.09],
        [1, 0.91],
        [0.91, 1],
        [0, 1],
      ],
      42,
    )
    return foam(b)
  }
  if (chairs) {
    const k = o.color ?? 0xa7623e
    for (const s of [-1, 1]) {
      for (const z of [-1, 1])
        b.rod(
          'walnut',
          walnut,
          [s * w * 0.42, 0, z * d * 0.43],
          [s * w * 0.33, deck - h * 0.081, z * d * 0.32],
          0.013,
          0.025,
        )
      b.rod(
        'walnut',
        walnut,
        [s * w * 0.36, deck - 0.13, -d * 0.37],
        [s * w * 0.405, h - 0.071, -d * 0.425],
        0.016,
        0.018,
      )
      b.rod('walnut', walnut, [s * w * 0.383, 0.217, -d * 0.38], [s * w * 0.383, 0.217, d * 0.38], 0.013)
    }
    b.rod('walnut', walnut, [-w * 0.38, 0.213, d * 0.38], [w * 0.38, 0.213, d * 0.38], 0.013)
    b.box('walnut', walnut, 0, deck - 0.094, 0, w * 0.927, 0.045, d * 0.94, 0.022)
    b.add(base, k, saddlePad(w * 0.963, 0.079, d * 0.924), 0, deck - 0.037, 0.012)
    b.add('walnut', walnut, saddlePad(w, h * 0.193, d * 0.128), 0, h * 0.892, -0.369 * d, -0.16)
    return foam(b)
  }
  const button = new T.Color(tone).multiplyScalar(1.32).getHex()
  const phase = b.random() * Math.PI * 2
  if (lounge) {
    b.box('walnut', walnut, 0, h * 0.14, 0, w * 0.965, h * 0.067, d * 0.93, 0.011)
    b.box(base, tone, 0, h * 0.231, 0, w * 0.967, h * 0.137, d * 0.947, 0.047)
    for (const sign of [-1, 1]) {
      const x = sign * (w - edge) * 0.5
      for (const end of [-1, 1]) {
        b.rod(
          'walnut',
          walnut,
          [sign * w * 0.46, 0.008, end * d * 0.438],
          [sign * w * 0.414, h * 0.15, end * d * 0.384],
          0.017,
          0.033,
          10,
        )
        b.box(
          'walnut',
          walnut,
          x,
          h * 0.443,
          end * d * 0.372,
          edge * 0.98,
          h * 0.586,
          0.049,
          0.011,
          -end * 0.123,
        )
        b.sphere(
          'walnut',
          0xd4a15f,
          sign * (w / 2 - 0.002),
          h * 0.672,
          end * d * 0.372 - end * h * 0.028,
          0.005,
          0.009,
          0.009,
          8,
        )
      }
      b.box('walnut', walnut, x, h * 0.737, 0, edge, 0.039, d * 0.934, 0.016)
    }
  } else {
    b.box('walnut', 0x563823, 0, h * 0.071, 0, w * 0.882, h * 0.142, d * 0.901, 0.021)
    b.box(base, tone, 0, h * 0.208, 0, w * 0.982, h * 0.187, d * 0.93, 0.074)
  }
  const support = o.pillows || o.blanket ? upholstery(w, d, deck) : undefined
  const n = Math.max(1, Math.round(w / 1.003)),
    unit = (w - 2 * edge) / n
  for (const sign of [-1, 1]) {
    const armH = chester ? 0.817 : lounge ? 0.564 : 0.617
    const arm = saddlePad(d, h * armH, edge * (lounge ? 0.68 : 1), {
      leather,
      buttons: false,
      phase: phase + sign * 2.4,
      arm: true,
    })
    const x = sign * (w - edge) * 0.5,
      y = h * ((lounge ? 0.163 : 0.12) + armH * 0.5)
    b.add(base, tone, arm, x, y, 0, 0, (sign * Math.PI) / 2)
  }
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) * 0.5) * unit
    const seat = saddlePad(unit - 0.006, h * 0.234, d * 0.715, {
      leather, buttons: false, phase: phase + 1.9 * i, face: 'seat',
    })
    support?.add(seat, x, deck - h * 0.118, d * 0.129)
    b.add(base, tone, seat, x, deck - h * 0.118, d * 0.129)
    const buttons = leather && h * 0.66 > d * 0.245
    const anchors: T.Vector3[] = []
    const back = saddlePad(unit - 0.004, h * 0.66, d * 0.245, {
      leather, buttons, phase: phase + 1.7 * i + 0.6, face: 'back', anchors,
    })
    const y = h * 0.665,
      z = -d * 0.351,
      tilt = -Math.min(0.096, 0.079 * d / h)
    for (const pt of anchors) {
      const r = Math.min(0.014, unit * 0.037, d * 0.017)
      pt.z += r * 0.52
      pt.applyAxisAngle(new T.Vector3(1, 0, 0), tilt)
      b.sphere(base, button, x + pt.x, y + pt.y, z + pt.z, r, r, r * 0.68, 8)
    }
    b.add(base, tone, back, x, y, z, tilt)
  }
  if (support) {
    const accent = detail(b.parent, o, b.lib, 8.5)
    if (o.blanket) throwCloth(accent, b, false, support, w * 0.5 - edge)
    const count = clamp(Math.round(o.pillows ?? 0), 0, Math.floor(w / 0.52))
    for (let i = 0; i < count; i++) {
      const s = i % 2 ? 1 : -1,
        j = Math.floor(i / 2)
      const width = Math.min(j ? 0.437 : 0.49, h * 0.58, w * 0.28)
      const height = width * (i % 4 === 3 ? 0.65 : i % 4 === 2 ? 0.91 : 1)
      const x = s * (w * 0.5 - edge - width * 0.46 - j * width * 0.845)
      const y = deck + height * 0.414,
        z = d * (-0.098 + j * 0.14)
      shadeContact(b, base, x, deck, z, width * 0.51, height * 0.31, d * 0.129, 0.79)
      shadeContact(b, base, x, y, -d * 0.21, width * 0.56, height * 0.59, d * 0.11, j ? 0.34 : 0.68)
      const twist = 0.093 * Math.sin(phase + 2.8 * i)
      const depth = Math.min(0.23, width * 0.51, 0.235 * d)
      for (const g of makePillow(width, height, depth, phase + i * 1.4, i % 4)) {
        lean(g, support.height, w * 0.5 - edge, -d * 0.186, x, y, z,
          (j ? -0.28 : -0.193) + twist, -s * 0.17, -s * (j ? -0.087 : 0.145) + twist)
        accent.add('velvet', 0xffffff, g)
      }
    }
    return foam(b, finishCovers(accent))
  }
  foam(b)
}
export function bed(b: Batch) {
  const { w, h, d } = b
  b.box(b.o.material ?? 'walnut', b.o.color ?? walnut, 0, h * 0.21, 0, w, h * 0.42, d, 0.038)
  const phase = b.random() * 2 * Math.PI
  const head = saddlePad(w, h * 1.86, d * 0.067, { leather: false, buttons: false, phase, face: 'headboard' })
  b.add('boucle', 0xab8b68, head, 0, h * 0.93, -d * 0.465)
  b.box('linen', 0xe8dec8, 0, h * 0.62, d * 0.031, w * 0.994, h * 0.411, d * 0.919, 0.06)
  const duvet = saddlePad(w * 0.998, h * 0.2, d * 0.731, { leather: false, buttons: false, phase, face: 'duvet' })
  const support = upholstery(w, d, h * 0.825)
  support.add(duvet, 0, h * 0.913, d * 0.129)
  b.add('linen', 0xf3e7d4, duvet, 0, h * 0.913, d * 0.129)
  for (const a of [-1, 1]) {
    const twist = 0.12 * Math.sin(phase + a)
    shadeContact(b, 'linen', a * w * 0.224, 0.929 * h, -d * 0.275, w * 0.21, h * 0.21, d * 0.134, 0.65)
    const height = Math.min(0.54, d * 0.241),
      depth = Math.min(0.258, h * 0.41)
    for (const g of makePillow(w * 0.39, height, depth, phase + a * 0.93)) {
      lean(g, support.height, w * 0.49, -d * 0.425, a * w * 0.224, h * 0.986,
        -d * (0.32 + twist * 0.08), -1.244 + twist, a * 0.081 + twist * 0.5, 0)
      b.add('linen', ivory, g)
    }
  }
  if (b.o.blanket) {
    const accent = detail(b.parent, b.o, b.lib, 7.1)
    throwCloth(accent, b, true, support, w * 0.5)
    accent.build()
  }
  b.build()
}
