import * as T from 'three'
import { Batch, detail, walnut, ivory, clamp } from './collection-mesh.js'
import { finishCovers, printCover } from './textile.js'

type Cushion = { leather: boolean; buttons: boolean; phase: number; arm?: boolean }

// A rounded box spends almost all its samples on the bevel and spans the
// middle with two triangles. Keep a grid over the flat cut too, for the
// depression under the sitter and the pulls around upholstered buttons.
export function saddlePad(w: number, h: number, d: number, cutStyle?: Cushion) {
  const seat = h < d
  const buttons = !seat && !!cutStyle?.buttons
  const dims = [w, h, d]
  const wide = seat && w > 1
  const narrow = cutStyle && !buttons && !wide
  const steps = [
    wide ? 20 : buttons ? 18 : narrow ? 12 : 14,
    seat ? 7 : buttons ? 14 : narrow ? 10 : 12,
    seat ? (wide ? 15 : narrow ? 10 : 12) : 7,
  ]
  const shell = new T.BoxGeometry(w, h, d, steps[0], steps[1], steps[2])
  const { position, normal, uv } = shell.attributes
  const radius = Math.min(w, h, d) * 0.384
  const core = dims.map((s) => s * 0.5 - radius)
  const ids = new Uint32Array(position.count)
  const tint = cutStyle && new T.BufferAttribute(new Float32Array(position.count * 3), 3)
  const phase = cutStyle?.phase ?? 0
  const patina = cutStyle?.leather
  const cut = [0, 0, 0],
    bend = [0, 0, 0]
  for (let i = 0; i < position.count; i++) {
    const source = [position.getX(i), position.getY(i), position.getZ(i)]
    for (let k = 0; k < 3; k++) {
      const n = steps[k]
      const j = Math.round((source[k] / dims[k] + 0.5) * n)
      ids[i] = ids[i] * (n + 1) + j
      // Three rings from each flat face to the halfway line on the bevel.
      const t = T.MathUtils.clamp(j, 3, n - 3)
      cut[k] = ((2 * (t - 3)) / (n - 6) - 1) * core[k]
      bend[k] = j - t
    }
    // A sewn groove and its rounded lip are part of the panel grid. They
    // survive minification, with no overlapping sub-pixel seam geometry.
    const facingCut = bend[seat ? 1 : 2]
    const acrossCut = Math.max(Math.abs(bend[0]), Math.abs(bend[seat ? 2 : 1]))
    const seam = cutStyle && Math.abs(facingCut) === 3 && acrossCut === 3
    const piping = cutStyle && Math.abs(facingCut) === 3 && acrossCut === 2
    const f = (radius + (seam ? -0.0014 : piping ? 0.0007 : 0)) / Math.hypot(...bend)
    const x = cut[0] + f * bend[0]
    const y = cut[1] + f * bend[1]
    const z = cut[2] + f * bend[2]
    const u = (2 * x) / w,
      v = seat ? (2 * z) / d : (2 * y) / h
    const front = T.MathUtils.smoothstep(seat ? y / h : z / d, 0.04, 0.46)
    const rimU = 1 - u * u,
      rimV = 1 - v * v
    const pressure = Math.exp(-4.7 * (u - 0.06) ** 2 - 6.1 * (v + 0.14) ** 2)
    const slack =
      0.0058 * Math.exp(-3.6 * rimU) * Math.sin(22 * v + 4 * u + phase + 2.3 * Math.cos(7 * v)) +
      0.0044 * Math.exp(-4.7 * rimV) * Math.sin(28 * u - 5 * v + phase + 1.8 * Math.sin(9 * u))
    let bulge =
      wide && !cutStyle
        ? (slack * 0.36 + 0.0031 * rimU * rimV) * (1 - T.MathUtils.smoothstep(Math.abs(x), 0.229, 0.31))
        : (seat ? 0.019 : 0.021) * rimU * rimV - (seat ? 0.016 : 0.008) * pressure + slack
    let tuft = 0
    if (buttons) {
      // The button cores sit four flat-panel subdivisions apart. Resolve
      // the diagonal tension lines on the same lattice as the stems.
      const step = (2 * core[0]) / (steps[0] - 6)
      const dx = x / step - 4 * clamp(Math.round(x / (4 * step)), -1, 1)
      const dy = y / ((2 * core[1]) / (steps[1] - 6))
      const cup = Math.exp(-0.88 * (dx * dx + dy * dy))
      const pull = Math.exp(-2.2 * (Math.abs(dx) - Math.abs(dy)) ** 2)
      tuft = 0.72 * cup + 0.28 * pull * Math.exp(-0.26 * (dx * dx + dy * dy))
      bulge -= Math.min(0.048, d * 0.19) * tuft
    }
    if (tint) {
      const facing = seat ? y / h : z / d
      // Natural occlusion at cushion joins and deeper creases. The
      // backward-facing surface stays readable when walking around a chair.
      const contact = 1 - 0.42 * Math.exp(-14 * rimU) - 0.27 * Math.exp(-12 * rimV)
      const under = seat ? 0.66 + 0.34 * (0.5 + facing) : 0.71 + 0.29 * (0.5 + y / h)
      const ripple = 0.5 * Math.sin(17 * u + 8.3 * v + phase) + 0.5 * Math.cos(9 * u - 11 * v)
      const edge = Math.exp(-5 * Math.abs(facing - 0.37))
      const polish = patina ? 1.06 + 0.36 * edge + 0.12 * ripple : 1 + 0.036 * ripple
      const thread = seam ? 0.59 : piping ? 1.09 : 1
      const value = polish * under * contact * (1 - 0.67 * tuft * front) * (1 + 17 * slack) * thread
      tint.setXYZ(i, value, value * (patina ? 1 + 0.11 * edge : 1), value)
      bulge += 0.005 * (rimU * rimV + ripple * edge)
      // Keep padding behind the walnut stiles, even at the crest of a fold.
      if (cutStyle.arm) bulge = Math.min(d * 0.116, bulge * 0.38)
    }
    position.setXYZ(i, x, y + (seat ? front * bulge : 0), z + (seat ? 0 : front * bulge))
    // Use the rolled distance at a corner so a crease doesn't widen where
    // the leather wraps underneath. Keep separate UVs at each cut line.
    const nx = normal.getX(i),
      ny = normal.getY(i),
      nz = normal.getZ(i)
    const arc = (axis: number) => cut[axis] + radius * Math.atan2(bend[axis], 3)
    const s = nx ? -nx * arc(2) : (nz || 1) * arc(0)
    const t = ny ? -ny * arc(2) : arc(1)
    uv.setXY(i, 1.15 * s + 3.52 * w, 1.15 * t + 3.61 * h)
  }

  // Weld only shading normals. Averaging the three cuts at a corner
  // removes seams in highlights without connecting their texture charts.
  if (tint) shell.setAttribute('color', tint)
  shell.computeVertexNormals()
  const sums = new Map<number, T.Vector3>()
  const n = new T.Vector3()
  for (let i = 0; i < ids.length; i++) {
    const key = ids[i]
    n.fromBufferAttribute(normal, i)
    const sum = sums.get(key)
    if (sum) sum.add(n)
    else sums.set(key, n.clone())
  }
  for (const sum of sums.values()) sum.normalize()
  for (let i = 0; i < ids.length; i++) {
    const avg = sums.get(ids[i])!
    normal.setXYZ(i, avg.x, avg.y, avg.z)
  }
  return shell
}

// Two pressurised cloth surfaces stitched together. Puckering is strongest
// close to the seam and the piping follows the same compressed edges.
export function makePillow(width: number, height: number, depth: number, phase: number, panel?: number) {
  const shape = (u: number, v: number, side: number) => {
    const rim = Math.max(0, (1 - u * u) * (1 - v * v))
    const foldX =
      Math.sin(23 * u + phase + 5 * v) * Math.exp(-5 * (1 - v * v)) * (0.5 + 0.5 * Math.sin(13 * u + v))
    const foldY =
      Math.sin(19 * v + phase - 4 * u) * Math.exp(-4 * (1 - u * u)) * (0.5 + 0.5 * Math.cos(12 * v + u))
    const gather = Math.exp(-7 * (1 - u * u * v * v)) * Math.abs(Math.sin(17 * u + 22 * v + phase))
    const pinch = Math.exp(-((u - 0.41 * Math.cos(phase) - 0.16 * v) ** 2) / 0.017 - 7 * (1 - v))
    const weight = Math.exp(-((u + 0.17 * Math.cos(phase)) ** 2) * 2 - 12 * (v + 0.76) ** 2)
    const loft = 1 - 0.29 * (foldX + foldY) - 0.18 * gather - 0.42 * pinch + 0.17 * weight
    const z = side * depth * 0.5 * Math.pow(rim, 0.39) * loft
    const x = width * 0.5 * u * (1 - 0.083 * (1 - v * v)) + 0.008 * foldX + 0.008 * v * Math.sin(phase)
    const y = height * 0.5 * v * (1 - 0.058 * (1 - u * u)) + 0.009 * foldY - 0.019 * pinch
    return new T.Vector3(x, y, z + 0.016 * Math.sin(4 * u + phase + v) + 0.007 * Math.cos(v * 5.61 + u))
  }
  const count = panel === undefined ? 14 : 12
  const panels = [-1, 1].map((side) => {
    const geo = new T.PlaneGeometry(1, 1, count, count)
    const pos = geo.attributes.position,
      uv = geo.attributes.uv
    for (let i = 0; i < pos.count; i++) {
      const x = 2 * uv.getX(i) - 1,
        y = 2 * uv.getY(i) - 1
      const p = shape(x * side, y, side)
      pos.setXYZ(i, p.x, p.y, p.z)
      // Feed the same length of yarn into both directions, including the
      // return at the piping. Each cover is cut from a different part.
      const ease = 1 + 0.18 * (1 - (x * x + y * y) / 2)
      if (panel === undefined)
        uv.setXY(i, phase + 1.46 * width * x * ease, phase * 0.61 + 1.46 * height * y * ease)
      else uv.setXY(i, 0.5 + 0.5 * x * (1.18 - 0.18 * x * x), 0.5 + 0.5 * y * (1.18 - 0.18 * y * y))
    }
    if (panel !== undefined) printCover(geo, panel, false)
    geo.computeVertexNormals()
    return geo
  })
  const edge: T.Vector3[] = []
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < count; j++) {
      const k = (2 * j) / count - 1
      const x = [k, 1, -k, -1][i],
        y = [-1, k, 1, -k][i]
      edge.push(shape(x, y, 0))
    }
  const perimeter = new T.CatmullRomCurve3(edge, true)
  const piping = new T.TubeGeometry(perimeter, 4 * count, 0.003, 4, true)
  const welt = piping.attributes.uv
  const length = perimeter.getLength()
  for (let i = 0; i < welt.count; i++) {
    welt.setXY(i, 2.92 * length * welt.getX(i), 0.083 * welt.getY(i))
  }
  if (panel !== undefined) printCover(piping, panel, true)
  return [...panels, piping]
}

// Parametric contact depression, in seat space. Only the occupied seat
// updates its buffer and updates stop once the pad has settled.
export function foam(b: Batch) {
  const { w, h, d } = b
  const parts = b.build()
  for (const [key, mesh] of parts) {
    if (key !== (b.o.material ?? 'boucle')) continue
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
        (1 - T.MathUtils.smoothstep(y, h * 0.53, h * 0.61)) *
        (1 - T.MathUtils.smoothstep(Math.abs(x) / w, 0.33, 0.41))
      if (!fade || Math.abs(z) > 0.51 * d) continue
      const depression = sink(x, z) * fade
      if (Math.abs(depression) < 0.00015) continue
      affect.push(i)
      rest.push(y)
      pressure.push(depression)
      normals.push(n.getX(i), n.getY(i), n.getZ(i))
      left.push(fade * (sink(x + 0.001, z) - sink(x - 0.001, z)) * 500)
      front.push(fade * (sink(x, z + 0.001) - sink(x, z - 0.001)) * 500)
    }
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

function throwCloth(b: Batch, bed: boolean) {
  const { w, h, d } = b
  const width = w * (bed ? 0.89 : 0.211)
  const x = bed ? 0 : w * 0.273
  const top = h * (bed ? 1.014 : 0.52),
    lip = d * (bed ? 0.49 : 0.497)
  const curve = new T.CatmullRomCurve3(
    [
      [bed ? -0.012 : -0.19, 0.01],
      [0.13, 0.003],
      [0.237, 0.005],
      [0.281, 0.002],
      [0.316, -0.015],
      [0.34, -0.063],
      [0.347, -0.24],
      [0.354, -0.337],
    ].map(([z, y]) => new T.Vector3(0, top + y * top * 1.72, lip + (z - 0.33) * d)),
  )
  const g = new T.PlaneGeometry(1, 1, bed ? 54 : 31, bed ? 26 : 20)
  const { position: p, uv } = g.attributes
  const tint = !bed && new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i),
      v = 1 - uv.getY(i)
    const c = curve.getPointAt(v),
      t = curve.getTangentAt(v)
    const drop = T.MathUtils.smoothstep(v, 0.55, 0.9)
    const gather = bed ? 0 : Math.exp(-1.6 * v) * (0.011 + 0.015 * Math.cos(18 * u + 3 * v))
    const drape =
      gather +
      0.026 +
      0.014 * Math.sin(28 * u + 3.7 * v) +
      0.006 * Math.sin(51 * u - 2.6 * v) +
      0.009 * Math.cos(9 * u + v)
    p.setXYZ(
      i,
      x + width * (u - 0.5) + 0.013 * Math.sin(11 * u + v) + 0.03 * (1 - v),
      c.y + t.z * drape + drop * 0.034 * Math.cos(9 * u),
      c.z - t.y * drape,
    )
    if (tint) {
      const occlusion = 0.74 + 0.26 * T.MathUtils.smoothstep(drape, 0, 0.048)
      tint.setXYZ(i, occlusion, occlusion, occlusion)
      uv.setXY(i, (262 + u * 244) / 512, (6 + v * 244) / 256)
    } else uv.setXY(i, u * width, v)
  }
  if (tint) g.setAttribute('color', tint)
  g.computeVertexNormals()
  // The throw is visible from both sides, the final row carries a knotted fringe.
  const col = bed ? 0x8e573d : 0xffffff
  const row = (1 + g.parameters.widthSegments) * g.parameters.heightSegments
  for (let i = 0; i <= 31; i++) {
    const j = row + Math.round((i / 31) * g.parameters.widthSegments)
    const u = p.getX(j),
      v = p.getY(j),
      z = p.getZ(j)
    b.rod(
      'wool',
      ivory,
      [u, v, z],
      [u + 0.015 * Math.sin(i), v - 0.041 - 0.022 * b.random(), z + 0.003],
      0.0035,
      0.002,
      4,
    )
  }
  if (!bed) {
    // Fringe yarn is cut from undyed fabric, not the tartan.
    const strand = b.bins.get('wool')!.uv
    for (let i = 0; i < strand.length; i += 2) {
      strand[i] = 0.125
      strand[i + 1] = 0.25
    }
  }
  b.add('wool', col, g)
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
  const button = new T.Color(tone).multiplyScalar(1.43).getHex()
  if (lounge) {
    b.box('walnut', walnut, 0, h * 0.14, 0, w * 0.965, h * 0.067, d * 0.93, 0.011)
    b.box(base, tone, 0, h * 0.252, 0, w * 0.967, h * 0.18, d * 0.955, 0.047)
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
    b.box(base, tone, 0, h * 0.217, 0, w, h * 0.273, d * 0.973, 0.074)
  }
  const n = Math.max(1, Math.round(w / 1.003)),
    unit = (w - 2 * edge) / n
  for (const sign of [-1, 1]) {
    const armH = chester ? 0.817 : lounge ? 0.564 : 0.617
    const arm = saddlePad(d, h * armH, edge * (lounge ? 0.68 : 1), {
      leather,
      buttons: false,
      phase: sign * 2.4,
      arm: true,
    })
    const x = sign * (w - edge) * 0.5,
      y = h * ((lounge ? 0.163 : 0.12) + armH * 0.5)
    b.add(base, tone, arm, x, y, 0, 0, (sign * Math.PI) / 2)
  }
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) * 0.5) * unit
    const seat = saddlePad(unit - 0.008, h * 0.234, d * 0.777, { leather, buttons: false, phase: 1.9 * i })
    b.add(base, tone, seat, x, deck - h * 0.118, d * 0.098)
    const buttons = leather && h * 0.66 > d * 0.245
    const back = saddlePad(unit - 0.004, h * 0.66, d * 0.245, { leather, buttons, phase: 1.7 * i + 0.6 })
    const y = h * 0.665,
      z = -d * 0.351,
      tilt = -0.089
    if (buttons) {
      const { widthSegments: cols, heightSegments: rows } = back.parameters
      const centre = back.index!.getX(back.groups[4].start) + (rows / 2) * (cols + 1) + cols / 2
      const axis = new T.Vector3(1, 0, 0),
        pt = new T.Vector3()
      for (let k = -1; k <= 1; k++) {
        pt.fromBufferAttribute(back.attributes.position, centre + k * 4)
        pt.z += 0.003
        pt.applyAxisAngle(axis, tilt)
        b.sphere(base, button, x + pt.x, y + pt.y, z + pt.z, 0.014, 0.014, 0.008, 8)
      }
    }
    b.add(base, tone, back, x, y, z, tilt)
  }
  if (o.pillows || o.blanket) {
    const accent = detail(b.parent, o, b.lib, 8.5)
    const count = clamp(Math.round(o.pillows ?? 0), 0, Math.floor(w / 0.52))
    for (let i = 0; i < count; i++) {
      const s = i % 2 ? 1 : -1,
        j = Math.floor(i / 2)
      const width = Math.min(j ? 0.437 : 0.49, h * 0.58, w * 0.28)
      const height = width * (i % 4 === 3 ? 0.65 : i % 4 === 2 ? 0.91 : 1)
      const x = s * (w * 0.5 - edge - width * 0.46 - j * width * 0.822)
      const y = deck + height * 0.44,
        z = d * (-0.098 + j * 0.146)
      for (const g of makePillow(width, height, 0.21, 1 + i * 0.7, i % 4))
        accent.add('velvet', 0xffffff, g, x, y, z, j ? -0.263 : -0.176, -s * 0.17, -s * (j ? -0.083 : 0.145))
    }
    if (o.blanket) throwCloth(accent, false)
    finishCovers(accent)
  }
  foam(b)
}
export function bed(b: Batch) {
  const { w, h, d } = b
  b.box(b.o.material ?? 'walnut', b.o.color ?? walnut, 0, h * 0.21, 0, w, h * 0.42, d, 0.038)
  b.box('boucle', 0xab8b68, 0, h * 0.93, -d * 0.465, w, h * 1.86, d * 0.067, 0.065)
  b.box('linen', 0xe8dec8, 0, h * 0.62, d * 0.031, w * 0.994, h * 0.411, d * 0.919, 0.06)
  b.add('linen', 0xf3e7d4, saddlePad(w * 0.998, h * 0.236, d * 0.731), 0, h * 0.885, d * 0.129)
  for (const a of [-1, 1])
    for (const g of makePillow(w * 0.39, 0.51, 0.245, a * 0.93)) {
      b.add('linen', ivory, g, a * w * 0.224, h * 0.979, -d * 0.32, -1.23, a * 0.081)
    }
  b.build()
  if (b.o.blanket) {
    const accent = detail(b.parent, b.o, b.lib, 7.1)
    throwCloth(accent, true)
    accent.build()
  }
}
