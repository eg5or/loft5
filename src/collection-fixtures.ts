import * as T from 'three'
import {
  Batch,
  Library,
  detail,
  walnut,
  ink,
  oak,
  ivory,
  chalk,
  gold,
  tau,
  clamp,
  type Shade,
  type Vec,
} from './collection-mesh.js'
import { rug, wallOffset } from './collection-room.js'
import { onTop, offset } from './furniture.js'

const earthen = [
  [0, 0],
  [0.74, 0],
  [0.84, 0.04],
  [0.998, 0.36],
  [0.95, 0.58],
  [0.62, 0.75],
  [0.56, 0.84],
  [0.58, 0.987],
  [0.6, 1],
  [0.51, 1],
  [0.5, 0.87],
  [0, 0.65],
]
const plate = [
  [0, 0],
  [0.67, 0],
  [0.93, 0.36],
  [1, 0.85],
  [0.995, 1],
  [0.91, 0.73],
  [0.81, 0.33],
  [0.64, 0.18],
  [0, 0.18],
]
function vase(b: Batch, x: number, y: number, z: number, r = 0.09, h = 0.185, col = 0xb69b77) {
  b.lathe('ceramic', col, x, y, z, r, h, earthen, 20)
}
function posFree(b: Batch, x: number, z: number, rx: number, rz = rx) {
  const [u, v] = offset(b.o, z, x)
  if (Math.abs(x) + rx > b.w * 0.5 || Math.abs(z) + rz > b.d * 0.5) return false
  return !b.lib.world.props.some(
    (p) =>
      Math.abs(p.y - p.size[1] * 0.5 - b.h) < 0.015 &&
      Math.abs(u - p.x) < rx + p.size[0] * 0.5 + 0.013 &&
      Math.abs(v - p.z) < rz + p.size[2] * 0.5 + 0.013,
  )
}
function bouquet(b: Batch, x: number, y: number, z: number, r: number) {
  vase(b, x, y, z, r, 2.1 * r, 0x927c66)
  const o = y + r * 1.73
  for (let i = 0; i < 8; i++) {
    const a = 2.4 * i,
      u = Math.cos(a),
      v = Math.sin(a),
      s = r * (1.9 + b.random())
    const X = x + u * s,
      Y = o + r * (1.2 + b.random() * 2.13),
      Z = z + v * s
    b.rod('leaf', 0x616635, [x, o, z], [X, Y, Z], 0.0024, 0.0016, 5)
    for (let j = 0; j < 5; j++) {
      const t = 0.42 + j * 0.14,
        q = x + u * s * t,
        p = z + v * s * t
      const l = new T.SphereGeometry(1, 6, 4).scale(r * 0.126, r * 0.386, r * 0.039)
      b.add('leaf', j % 2 ? 0x827d3c : 0x50592b, l, q, o + (Y - o) * t, p, 0.82, a + (j % 2 ? 1 : -1) * 0.86)
    }
    if (i % 3) b.sphere('ceramic', i % 2 ? 0xedc677 : 0xe9e1c4, X, Y, Z, r * 0.104, r * 0.116, r * 0.103, 6)
  }
}
export function tables(b: Batch) {
  const { w, h, d, o } = b,
    key = o.material ?? 'walnut',
    c = o.color ?? walnut
  const island = o.asset === 'kitchen.island'
  const t = Math.min(h * 0.12, island ? 0.06 : 0.041)
  if (o.asset === 'table.pedestal') {
    b.cylinder(key, c, 0, h * 0.053, 0, w * 0.382, h * 0.106, w * 0.32)
    b.cylinder(key, c, 0, h * 0.516, 0, w * 0.258, h * 0.876, w * 0.18)
    b.cylinder(key, c, 0, h - t * 0.5, 0, w * 0.5, t, w * 0.5, 44)
    return
  }
  b.box(key, c, 0, h - 0.5 * t, 0, w, t, d, t * 0.46)
  if (island) {
    b.box('walnut', 0x734831, 0, (h - t) * 0.5, -d * 0.099, w * 0.929, h - t, d * 0.653, 0.008)
    for (const s of [-1, 1]) b.box(key, c, s * (w * 0.5 - 0.028), 0.5 * (h - t), 0, 0.056, h - t, d, 0.012)
    const n = Math.ceil(w / 0.041)
    for (let i = 1; i < n; i++)
      b.box(
        'walnut',
        0x915c38,
        (i / n - 0.5) * w * 0.941,
        (h - t) * 0.5,
        d * 0.232,
        (w / n) * 0.72,
        h - t,
        0.017,
        0.005,
      )
    const drop = b.lib.world.plan.height - h - 0.88
    if (drop > 0.26) {
      const y = h + 0.879
      b.cylinder('brass', ink, 0, y + 0.5 * drop, 0, 0.0055, drop)
      b.cylinder('brass', gold, 0, y + 0.09, 0, 0.042, 0.127)
      b.cylinder('brass', gold, 0, y + drop - 0.026, 0, 0.077, 0.052)
      const lamp = new T.Mesh(
        new T.SphereGeometry(0.21, 36, 23).scale(1, 0.54, 1),
        new T.MeshStandardMaterial({ emissive: 0xffbe75, emissiveIntensity: 1.55, color: ivory }),
      )
      lamp.position.y = y
      lamp.userData.pickThrough = true
      b.parent.add(lamp)
      b.cylinder('brass', gold, 0, y - 0.108, 0, 0.082, 0.014)
    }
  } else {
    for (const s of [-1, 1])
      for (const q of [-1, 1])
        b.rod(
          'walnut',
          0x553320,
          [s * w * 0.43, 0.003, q * d * 0.405],
          [s * w * 0.391, h - t, q * d * 0.37],
          0.016,
          0.036,
          10,
        )
    for (const s of [-1, 1])
      b.box('walnut', walnut, 0, h - t - 0.029, s * d * 0.37, w * 0.795, 0.059, d * 0.041, 0.007)
  }
  if (o.asset === 'table.travertine') rug(b)
  if (b.lib.clutter < 0.19 || Math.min(w, d) < 0.48) return
  const details = detail(b.parent, o, b.lib, 7.8)
  if (o.asset === 'desk.writer') {
    if (posFree(b, 0.063, -d * 0.31, 0.31, 0.114)) {
      details.box('plastic', ink, 0.063, h + 0.035, -d * 0.31, 0.235, 0.029, 0.21, 0.012)
      details.box('steel', 0x6a6964, 0.063, h + 0.142, -d * 0.31, 0.055, 0.269, 0.046, 0.017)
      details.box('plastic', ink, 0.063, h + 0.332, -d * 0.31, 0.61, 0.364, 0.038, 0.018)
      details.box('glass', 0x283739, 0.063, h + 0.332, -d * 0.31 + 0.02, 0.578, 0.333, 0.003)
      if (posFree(b, 0.046, 0.082, 0.19, 0.076)) {
        details.box('plastic', 0x716b69, 0.046, h + 0.013, 0.082, 0.379, 0.021, 0.146, 0.008)
        for (let i = 0; i < 15; i++)
          for (let j = 0; j < 5; j++)
            details.box(
              'plastic',
              0x25231f,
              0.046 + (i - 7) * 0.024,
              h + 0.027,
              0.082 + (j - 2) * 0.027,
              0.021,
              0.006,
              0.02,
            )
      }
    }
  } else if (island) {
    if (posFree(b, -w * 0.269, 0, 0.154)) {
      details.lathe('ceramic', 0xa5825d, -w * 0.269, h, 0, 0.154, 0.082, plate)
      for (let i = 0; i < 6; i++)
        details.sphere(
          'leaf',
          i % 2 ? 0xb7ae41 : 0x99a039,
          -w * 0.269 + 0.073 * Math.sin(i * 1.257),
          h + (i === 5 ? 0.133 : 0.07),
          0.073 * Math.cos(i * 1.257),
          0.042,
          0.057,
          0.044,
          9,
        )
    }
  } else if (posFree(b, 0.037, -d * 0.209, 0.101)) {
    bouquet(details, 0.037, h, -d * 0.209, 0.077)
  }
  details.build()
}

export function cabinet(b: Batch) {
  const { w, h, d, o } = b,
    face = o.color ?? oak,
    key = o.material ?? 'oak'
  b.box(key, walnut, 0, h * 0.065, 0, w * 0.937, h * 0.13, d * 0.883)
  b.box(key, face, 0, h - 0.019, 0, w, 0.038, d, 0.007)
  b.box(key, walnut, 0, h * 0.528, -d * 0.472, w, h * 0.86, 0.037)
  for (const s of [-1, 1]) b.box(key, face, s * (w * 0.5 - 0.019), h * 0.524, 0, 0.038, h * 0.864, d, 0.005)
  for (const y of [0.206, 0.439]) {
    b.box(key, face, 0, h * y, d * 0.47, w - 0.083, h * 0.225, d * 0.056, 0.004)
    b.box('brass', gold, 0, h * y, d * 0.512, w * 0.161, 0.009, 0.023, 0.004)
  }
  const tray = b.parent.children.find((c) => c instanceof T.Group)!
  const drawer = b.lib.batch(tray, o)
  drawer.box(key, face, 0, h * 0.738, d * 0.47, w - 0.081, h * 0.363, d * 0.056, 0.007)
  drawer.box('brass', gold, 0, h * 0.746, d * 0.518, w * 0.218, 0.021, 0.038, 0.007)
  drawer.box(key, 0x563925, 0, h * 0.567, 0, w - 0.098, 0.019, d * 0.861)
  for (const s of [-1, 1]) {
    drawer.box(key, walnut, (w * 0.5 - 0.054) * s, h * 0.716, 0, 0.015, h * 0.31, d * 0.858)
    drawer.box('steel', 0x9d9792, (w * 0.5 - 0.043) * s, h * 0.63, 0, 0.006, 0.024, d * 0.786)
  }
  drawer.box(key, walnut, 0, h * 0.72, -d * 0.429, w - 0.108, h * 0.33, 0.018)
  drawer.build()
  const row = b.lib.world.drawers.find((row) => row.id === o.id)!
  const contents = detail(tray, o, b.lib, 3.8)
  const z = d * 0.116,
    y = h * 0.567 + 0.012
  for (let i = 0; i < 4; i++)
    contents.box(
      'paper',
      i % 2 ? 0xffdda8 : 0x5c635f,
      -w * 0.154,
      y + 0.006 + i * 0.013,
      z,
      w * 0.32,
      0.012,
      d * 0.448,
      0,
      0,
      0.048 * i,
    )
  for (let i = 0; i < 6; i++) {
    const x = w * (0.109 + 0.033 * i)
    contents.rod(
      'paper',
      [0xb55a2a, 0xf6d68d, ink][i % 3],
      [x, y + 0.008, -d * 0.128],
      [x, y + 0.008, d * 0.326],
      0.007,
    )
  }
  contents.build()
  b.lib.steps.push(() => {
    if (row.progress < 0.05) contents.parent.visible = false
  })
  if (b.lib.clutter > 0.48 && posFree(b, -w * 0.239, 0, 0.136) && w > 0.7) bouquet(b, -w * 0.239, h, 0, 0.094)
}

export function books(b: Batch) {
  const { w, h, d, o } = b,
    hue = o.color ?? walnut,
    key = o.material ?? 'walnut'
  const rows = clamp(Math.round(h / 0.358), 1, 12)
  const thick = 0.03,
    span = (h - thick) / rows
  b.box(key, 0x483021, 0, h * 0.5, -d * 0.474, w, h, 0.018)
  for (const s of [-1, 1]) b.box(key, hue, s * (w * 0.5 - 0.017), h * 0.5, 0, 0.034, h, d)
  for (let i = 0; i <= rows; i++) b.box(key, hue, 0, thick * 0.5 + i * span, 0, w, thick, d)
  const bays = Math.max(1, Math.ceil(w / 1.35)),
    step = (w - 0.08) / bays
  for (let i = 1; i < bays; i++) b.box(key, hue, -w * 0.5 + i * step + 0.04, h * 0.5, 0, 0.032, h, d)
  const q = detail(b.parent, o, b.lib, 7.3)
  const colors = [0xb89760, 0xe3cc9b, 0x37534c, 0x9e452e, 0x293535, 0xceae8a, 0xead8b4, 0x8e6e44]
  for (let i = 0; i < rows; i++) {
    const y = thick + i * span
    for (let j = 0; j < bays; j++) {
      const x = (j - (bays - 1) * 0.5) * step
      if (o.asset === 'shelf.linen') {
        for (let k = 0; k < 3; k++)
          q.box('linen', colors[i % 3], x, y + 0.029 + k * 0.06, 0, step * 0.79, 0.058, d * 0.764, 0.025)
        continue
      }
      const stop = x - step * 0.453 + step * b.lib.clutter * (i % 3 === 0 ? 0.81 : 1.08)
      let pos = x - step * 0.453
      while (pos < stop - 0.069 && pos < x + step * 0.395) {
        const size = 0.026 + q.random() * 0.038
        const height = (span - thick) * (0.594 + q.random() * 0.361)
        const z = q.random() * 0.06 - 0.023
        const col = colors[Math.floor(q.random() * colors.length)]
        q.box('paper', col, pos + size / 2, y + height / 2, z, size - 0.002, height, d * 0.67)
        for (const r of [0.251, 0.763, 0.817])
          q.box('paper', ivory, pos + size / 2, y + height * r, z + d * 0.337, size * 0.776, 0.003, 0.0015)
        pos += size
      }
      if (x + step * 0.467 - pos > 0.241 && b.lib.clutter > 0.15)
        vase(q, x + step * 0.293, y, 0.01, 0.095, (span - thick) * 0.7, i % 2 ? ivory : 0x997755)
    }
  }
  q.build()
}
export function wardrobe(b: Batch) {
  const { w, h, d, o } = b,
    key = o.material ?? 'walnut',
    c = o.color ?? 0x866043
  b.box(key, ink, 0, h * 0.497, -d * 0.047, w, h * 0.982, d * 0.872)
  const n = Math.max(2, Math.round(w / 0.53))
  for (let i = 0; i < n; i++) {
    const x = ((i - (n - 1) * 0.5) * w) / n
    b.box(key, c, x, h * 0.49, d * 0.433, w / n - 0.007, h * 0.971, d * 0.112, 0.004)
    b.box(
      'brass',
      gold,
      x + ((i % 2 ? -0.382 : 0.382) * w) / n,
      h * 0.423,
      d * 0.511,
      0.019,
      h * 0.252,
      0.028,
      0.007,
    )
  }
}

function tap(b: Batch, x: number, y: number, z: number) {
  b.cylinder('steel', 0x9d9587, x, y + 0.012, z, 0.037, 0.024)
  b.pipe(
    'steel',
    0xd6cfc3,
    0.016,
    [
      [x, y, z],
      [x, y + 0.239, z],
      [x, y + 0.312, z + 0.024],
      [x, y + 0.347, z + 0.098],
      [x, y + 0.314, z + 0.178],
      [x, y + 0.258, z + 0.197],
    ],
    20,
  )
  b.rod('steel', gold, [x, y + 0.068, z], [x + 0.084, y + 0.105, z], 0.007)
}
export function cabinetry(b: Batch) {
  const { w, h, d, o } = b,
    oven = o.asset === 'kitchen.range',
    bath = o.asset === 'bath.vanity'
  const key = o.material ?? 'walnut',
    c = o.color ?? 0x926749
  const n = Math.max(2, Math.round(w / 0.615)),
    unit = w / n
  b.box(key, 0x523925, 0, h * 0.484, -d * 0.025, w, h * 0.948, d * 0.912, 0.006)
  b.box('stone', 0xd3be9c, 0, h - 0.024, 0, w, 0.048, d, 0.005)
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) * 0.5) * unit
    b.box(key, c, x, h * 0.518, d * 0.451, unit - 0.005, h * 0.836, 0.046, 0.004)
    b.box('brass', gold, x, h * 0.893, d * 0.498, 0.148, 0.014, 0.026)
  }
  if (!oven) {
    b.box('steel', 0x978e84, 0, h + 0.006, -0.03, 0.633, 0.012, d * 0.517, 0.006)
    b.box('ceramic', bath ? ivory : 0x544e49, 0, h + 0.011, -0.03, 0.587, 0.008, d * 0.453, 0.004)
    tap(b, 0, h, -d * 0.381)
  } else {
    b.box('plastic', ink, 0, h * 0.49, d * 0.471, 0.613, h * 0.723, 0.054, 0.006)
    b.box('steel', 0xb7b2aa, 0, h * 0.75, d * 0.512, 0.591, 0.093, 0.02)
    for (const a of [-1, 1])
      b.rod('steel', ink, [0.205 * a, h * 0.75, d * 0.52], [0.205 * a, h * 0.75, d * 0.56], 0.032, 0.03, 18)
    b.box('steel', 0x999187, 0, h * 0.646, d * 0.55, 0.508, 0.033, 0.026, 0.008)
    b.box('glass', 0x657077, 0, h * 0.396, d * 0.519, 0.473, 0.322, 0.016)
    b.box('plastic', ink, 0, h + 0.009, -0.01, 0.651, 0.018, 0.438, 0.008)
    for (const u of [-1, 1])
      for (const v of [-1, 1]) {
        b.cylinder('steel', 0x595753, u * 0.151, h + 0.019, v * 0.101, 0.094, 0.003)
        b.cylinder('plastic', ink, u * 0.151, h + 0.021, v * 0.101, 0.091, 0.003)
      }
  }
  const off = wallOffset(b.lib, o),
    ceiling = b.lib.world.plan.height
  if (!off || ceiling - h < 1.097) return
  const face = 0.044 - off
  b.box('stone', 0xd0bda6, 0, h + 0.317, face + 0.012, w, 0.633, 0.024)
  if (bath) {
    b.box('brass', gold, 0, h + 0.711, face + 0.031, w * 0.84, 1.083, 0.022, 0.008)
    b.box('mirror', 0xb4b3ad, 0, h + 0.711, face + 0.043, w * 0.84 - 0.034, 1.049, 0.011, 0.004)
    return
  }
  const H = ceiling - h - 0.644,
    Y = h + 0.63 + H * 0.5
  const depth = d * 0.575
  b.box('walnut', 0x50331f, 0, Y, face + 0.017, w, H, 0.034)
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) * 0.5) * unit
    if (oven || i > 0) {
      b.box('oak', 0x787955, x, Y, face + depth * 0.5, unit - 0.004, H, depth, 0.006)
    } else {
      for (let k = 0; k < 4; k++) {
        const y = Y - H * 0.5 + k * H * 0.25
        b.box('walnut', 0x8e643e, x, y + 0.016, face + depth * 0.5, unit, 0.032, depth)
        if (k === 1) {
          for (let l = 0; l < 5; l++)
            b.lathe('ceramic', ivory, x, y + 0.033 + 0.016 * l, face + depth * 0.51, 0.123, 0.039, plate, 20)
        } else
          for (let j = 0; j < 3; j++)
            vase(
              b,
              x + (j - 1) * unit * 0.282,
              y + 0.032,
              face + depth * 0.57,
              0.064,
              0.125 + 0.092 * b.random(),
              j === 0 ? 0xab8358 : ivory,
            )
      }
    }
  }
  const glow = new T.Mesh(
    new T.BoxGeometry(w - 0.042, 0.014, 0.014),
    new T.MeshBasicMaterial({ color: new T.Color(3.21, 1.92, 0.687) }),
  )
  glow.position.set(0, h + 0.627, face + depth - 0.041)
  b.parent.add(glow)
  if (!oven && b.lib.clutter > 0.18 && posFree(b, -w * 0.343, -d * 0.127, 0.116))
    bouquet(b, -w * 0.343, h, -d * 0.127, 0.108)
}
export function plumbing(b: Batch) {
  const { w, h, d, o } = b,
    wc = o.asset === 'bath.wc'
  const c = o.color ?? ivory,
    k = o.material ?? 'ceramic'
  if (wc) {
    b.box(k, c, 0, h * 0.45, 0.032, w, 0.091, d * 0.783, 0.041)
    b.box(k, c, 0, h * 0.54, -d * 0.198, w * 0.69, h * 0.88, d * 0.434, 0.062)
    b.sphere(k, c, 0, h * 0.513, 0.074, w * 0.484, h * 0.252, d * 0.366, 20)
    b.box(k, c, 0, h * 0.82, -d * 0.347, w * 0.964, h * 0.36, d * 0.263, 0.049)
    b.box(k, c, 0, h * 0.791, 0.08, w * 0.951, 0.065, d * 0.71, 0.031)
    return
  }
  const g = new T.LatheGeometry(
    [
      [0, 0],
      [0.81, 0],
      [0.881, 0.05],
      [1, 0.93],
      [0.99, 0.98],
      [0.92, 1],
      [0.89, 0.934],
      [0.782, 0.26],
      [0.72, 0.18],
      [0, 0.164],
    ].map(([x, y]) => new T.Vector2(x, y)),
    40,
  )
  g.scale(w * 0.5, h, d * 0.5)
  b.add(k, c, g)
  tap(b, 0, h * 0.979, -d * 0.464)
  b.rod('steel', 0x756760, [0, h * 0.166, 0], [0, h * 0.172, 0], 0.035, 0.035, 16)
}
