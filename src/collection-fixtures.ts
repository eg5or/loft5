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
import { inside } from './layout.js'
import { rug, wallOffset } from './collection-room.js'
import { fixture, posFree, stillLife } from './still-life.js'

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
// A small spun-brass reading light on the same circuit as the floor lamp.
// Its point is selected by the normal three-source budget, like other fixtures.
function readingLight(b: Batch) {
  const { w, h, d, parent } = b
  const { world } = b.lib
  const x = 0.22 * w,
    z = -0.29 * d
  if (b.lib.clutter < 0.52 || w < 1.3 || !posFree(b, x, z, 0.111)) return
  const room = world.plan.rooms.find((r) => inside(b.o.at, r))
  const circuit = room && world.plan.objects.find((o) => o.type === 'lamp' && inside(o.at, room))
  if (!circuit) return
  fixture(b, 'reading', x, z, 0.128)
  b.lathe('brass', 0x89633a, x, h, z, 0.064, 0.036, [
    [0, 0],
    [0.88, 0],
    [1, 0.1],
    [0.98, 0.4],
    [0.88, 0.59],
    [0.28, 0.8],
    [0.12, 1],
  ])
  b.cylinder('brass', gold, x, h + 0.126, z, 0.005, 0.209, 0.005, 12)
  b.cylinder('brass', 0x3c2b21, x, h + 0.201, z, 0.016, 0.026, 0.014, 16)
  b.lathe(
    'brass',
    0x885c2a,
    x,
    h + 0.208,
    z,
    0.101,
    0.078,
    [
      [0.961, 0],
      [1, 0.045],
      [0.965, 0.297],
      [0.889, 0.47],
      [0.72, 0.69],
      [0.45, 0.875],
      [0.1, 1],
      [0, 1],
    ],
    36,
  )
  b.cylinder('brass', gold, x, h + 0.29, z, 0.01, 0.01, 0.009)
  b.cylinder('brass', gold, x, h + 0.208, z, 0.101, 0.004, 0.101, 36)
  const shade = new T.Mesh(
    new T.SphereGeometry(0.094, 28, 12, 0, tau, Math.PI * 0.5, Math.PI * 0.5),
    new T.MeshStandardMaterial({ color: 0xeac897, emissive: 0xffae59, roughness: 0.54 }),
  )
  shade.scale.y = 0.39
  shade.position.set(x, h + 0.206, z)
  shade.userData.pickThrough = true
  const lamp = new T.PointLight(0xffbf78, 0, 1.46)
  lamp.name = 'loft5/reading'
  lamp.position.set(x, h + 0.16, z)
  parent.add(shade, lamp)
  b.lib.steps.push(() => {
    const on = world.lamps.get(circuit.id)
    lamp.intensity = on ? 0.196 : 0
    shade.material.emissiveIntensity = on ? 2.45 : 0
  })
}

function bouquet(b: Batch, x: number, y: number, z: number, r: number, support = b) {
  fixture(support, 'vase', x, z, r * 1.57)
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
    stillLife(b)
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
        new T.MeshStandardMaterial({ emissive: 0xffb76b, emissiveIntensity: 0.681, color: 0xac9470 }),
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
  if (o.asset === 'table.travertine') {
    rug(b)
    // The contact prints are a flat paper cut-out, present only with a canvas.
    const prints = b.parent.children.find((n) => n.userData.surface === 'paper')
    if (prints) fixture(b, 'proofs', prints.position.x, prints.position.z, 0.3, 0.22, false)
    readingLight(b)
  }
  if (b.lib.clutter < 0.19) return
  if (Math.min(w, d) < 0.48) return stillLife(b)
  const details = detail(b.parent, o, b.lib, 7.8)
  if (o.asset === 'desk.writer') {
    if (posFree(b, 0.063, -d * 0.31, 0.31, 0.114)) {
      fixture(b, 'monitor', 0.063, -d * 0.31, 0.235, 0.21, false)
      details.box('plastic', ink, 0.063, h + 0.0145, -d * 0.31, 0.235, 0.029, 0.21, 0.012)
      // The post meets the back shell, clear of the display face.
      details.box('steel', 0x6a6964, 0.063, h + 0.142, -d * 0.31 - 0.041, 0.055, 0.269, 0.046, 0.017)
      details.box('plastic', ink, 0.063, h + 0.332, -d * 0.31, 0.61, 0.364, 0.038, 0.018)
      details.box('glass', 0x283739, 0.063, h + 0.332, -d * 0.31 + 0.02, 0.578, 0.333, 0.003)
      if (posFree(b, 0.046, 0.082, 0.19, 0.076)) {
        fixture(b, 'keyboard', 0.046, 0.082, 0.379, 0.146, false)
        details.box('plastic', 0x716b69, 0.046, h + 0.0105, 0.082, 0.379, 0.021, 0.146, 0.008)
        for (let i = 0; i < 15; i++)
          for (let j = 0; j < 5; j++)
            details.box(
              'plastic',
              0x25231f,
              0.046 + (i - 7) * 0.024,
              h + 0.024,
              0.082 + (j - 2) * 0.027,
              0.021,
              0.006,
              0.02,
            )
      }
    }
  } else if (island) {
    const fruit = -w * 0.269
    if (posFree(b, fruit, 0, 0.154)) {
      fixture(b, 'fruit', fruit, 0, 0.21)
      details.lathe('ceramic', 0x425855, fruit, h, 0, 0.154, 0.082, plate)
      details.lathe('ceramic', 0xd5a363, fruit, h + 0.077, 0, 0.155, 0.005, [
        [1, 0],
        [1, 1],
        [0.98, 1],
      ])
      // An uneven ring, with a red apple resting on the fruit below it.
      const peel = [0xc87f2e, 0x9ca24a, 0xb44427, 0xe9a33b, 0xa2a34a, 0x9f3021]
      for (let i = 0; i < peel.length; i++) {
        const a = (i * tau) / 5 + 0.37,
          span = i === 5 ? 0 : 0.075
        const x = fruit + Math.sin(a) * span,
          z = Math.cos(a) * span
        const base = h + (i === 5 ? 0.074 : 0.015)
        details.lathe(
          'leaf',
          peel[i],
          x,
          base,
          z,
          0.044,
          0.085,
          [
            [0, 0],
            [0.59, 0.036],
            [0.9, 0.25],
            [1, 0.59],
            [0.89, 0.87],
            [0.51, 1],
            [0, 0.88],
          ],
          12,
        )
        details.rod('leaf', 0x573822, [x, base + 0.075, z], [x + 0.008, base + 0.103, z], 0.002, 0.0015, 5)
        if (i % 2)
          details.add(
            'leaf',
            0x51683b,
            new T.SphereGeometry(1, 8, 4).scale(0.034, 0.003, 0.013),
            x + 0.029,
            base + 0.091,
            z,
            -0.47,
            0.23,
            -0.23,
          )
      }
    }
    // A small end-grain board with cut citrus. Keep the centre/serving side free.
    const board = -0.067,
      z = 0.217
    if (w >= 1.65 && b.lib.clutter > 0.5 && posFree(b, board, z, 0.196, 0.135)) {
      fixture(b, 'board', board, z, 0.348, 0.189, false)
      b.box('walnut', 0x945b32, board, h + 0.01, z, 0.348, 0.02, 0.189, 0.009, 0, -0.201)
      for (const sign of [-1, 1]) {
        const shift = sign * 0.129
        b.box(
          'walnut',
          0x502e20,
          board + shift * Math.cos(0.201),
          h + 0.0203,
          z + shift * Math.sin(0.201),
          0.006,
          0.0006,
          0.17,
          0,
          0,
          -0.201,
        )
      }
      for (const sign of [-1, 1]) {
        const u = board + sign * 0.056,
          v = z + sign * 0.029
        details.lathe(
          'leaf',
          0xe48722,
          u,
          h + 0.02,
          v,
          0.041,
          0.039,
          [
            [0, 0],
            [0.38, 0.035],
            [0.74, 0.288],
            [0.94, 0.63],
            [1, 1],
            [0, 1],
          ],
          16,
        )
        details.cylinder('leaf', 0xffdc99, u, h + 0.0596, v, 0.038, 0.0012, 0.038, 16)
        for (let i = 0; i < 9; i++)
          details.add(
            'leaf',
            0xf6a028,
            new T.RingGeometry(0.004, 0.035, 3, 1, (i * tau) / 9, tau / 9 - 0.054),
            u,
            h + 0.0607,
            v,
            -Math.PI / 2,
          )
      }
    }
  } else if (posFree(b, 0.037, -d * 0.209, 0.101)) {
    bouquet(details, 0.037, h, -d * 0.209, 0.077, b)
  }
  details.build()
  stillLife(b)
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
  stillLife(b)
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
  const q = detail(b.parent, o, b.lib, b.lib.world.plan.architecture ? 13 : 7.3)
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
      const shelfHeight = span - thick
      const inset = Math.min(0.039, step * 0.117)
      const usable = step - 2 * inset
      const side = q.random() > 0.38 ? 1 : -1
      const origin = x - side * usable * 0.5
      const ink = (v: number) => (v === 0x293535 || v === 0x37534c || v === 0x9e452e ? 0xd4b478 : 0x523e2b)
      const pick = () => colors[Math.floor(q.random() * colors.length)]
      const density = b.lib.clutter
      const reserve =
        density > 0.28 && usable > 0.544 && q.random() < 0.57 ? Math.min(0.304, usable * 0.408) : 0
      const source = origin + side * (usable - reserve * 0.5)
      const max = Math.min(usable - reserve, usable * density * (0.67 + q.random() * 0.61))
      let pos = 0
      // An occasional matched series shares a binding but its volumes
      // vary in thickness. The title field and gilt bands belong to the
      // same paper batch, as do the exposed pages of a horizontal pile.
      let siblings = 0,
        spine = pick(),
        style = 0,
        height = 0,
        depth = 0
      while (pos + 0.027 <= max) {
        if (!siblings) {
          siblings = q.random() < 0.21 ? 2 + Math.floor(q.random() * 4) : 1
          spine = pick()
          height = shelfHeight * (0.571 + q.random() * 0.38)
          style = Math.floor(q.random() * 6)
          depth = d * (0.496 + 0.241 * q.random())
        }
        const thickness = Math.min(max - pos, 0.021 + q.random() * 0.041)
        const center = origin + side * (pos + thickness * 0.5)
        const front = d * (0.305 + q.random() * 0.115)
        const colour = new T.Color(spine).multiplyScalar(0.852 + 0.21 * q.random()).getHex()
        q.box('paper', colour, center, y + height / 2, front - depth / 2, thickness - 0.001, height, depth)
        const mark = (level: number, len: number, wide: number, tone: number) =>
          q.box(
            'paper',
            tone,
            center,
            y + height * level,
            front + 0.000615,
            thickness * wide,
            Math.min(height * 0.175, len),
            0.001,
          )
        if (style === 1 || style === 2 || style === 4) {
          mark(0.764, 0.0035, 0.84, ink(spine))
          mark(0.722, 0.0023, 0.84, ink(spine))
        }
        if (style === 2 || style === 3) mark(0.29, 0.006, 0.56, ink(spine))
        if (style === 1 || style === 5) mark(0.568, 0.052, 0.717, style === 1 ? ivory : 0x632f23)
        if (style === 0) mark(0.55, 0.089, 0.133, ink(spine))
        if (style === 4) mark(0.16, 0.003, 0.76, ink(spine))
        pos += thickness
        siblings--
      }
      if (reserve) {
        const layers = Math.min(5, Math.floor(shelfHeight / 0.051), 2 + Math.floor(q.random() * 4))
        let level = y
        for (let l = 0; l < layers; l++) {
          const length = reserve * (0.899 - 0.041 * l)
          const bx = source + (q.random() - 0.5) * reserve * 0.023
          const t = 0.023 + q.random() * 0.021,
            depth = d * (0.719 - 0.02 * l),
            z = d * 0.026
          const cover = pick()
          q.box('paper', cover, bx, level + t * 0.5, z, length, t, depth)
          q.box(
            'paper',
            0xd6bf97,
            bx,
            level + t * 0.5,
            z + depth * 0.5 + 0.0004,
            length * 0.934,
            t * 0.78,
            0.001,
          )
          level += t + 0.0002
        }
      } else if (usable - pos > 0.24 && density > 0.15 && d > 0.223 && q.random() > 0.3) {
        const bx = origin + side * (usable - 0.122)
        vase(
          q,
          bx,
          y,
          0.01,
          0.067 + 0.026 * q.random(),
          shelfHeight * (0.45 + 0.32 * q.random()),
          i % 2 ? ivory : 0x997755,
        )
      }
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
  if (bath) stillLife(b)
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
      const front = face + depth
      const split = H > 1.12 && unit > 0.3
      const lower = split ? 0.694 * H : H
      const bottom = Y - H / 2
      // Slightly recessed fronts and fine rails share the cabinet oak.
      b.box(
        'oak',
        0x717455,
        x,
        bottom + lower / 2,
        face + (depth - 0.012) / 2,
        unit - 0.005,
        lower,
        depth - 0.012,
        0.004,
      )
      if (split) {
        b.box(
          'oak',
          0x797c59,
          x,
          bottom + (H + lower) / 2 + 0.003,
          face + depth / 2,
          unit - 0.005,
          H - lower - 0.006,
          depth,
          0.003,
        )
        for (const sign of [-1, 1]) {
          b.box(
            'oak',
            0x848260,
            x + sign * (unit / 2 - 0.025),
            bottom + lower / 2,
            front - 0.006,
            0.044,
            lower,
            0.012,
          )
          b.box(
            'oak',
            0x848260,
            x,
            bottom + lower / 2 + sign * (lower / 2 - 0.022),
            front - 0.006,
            unit - 0.094,
            0.044,
            0.012,
          )
        }
        const u = x + ((oven ? i : i - 1) % 2 ? -1 : 1) * (unit / 2 - 0.026)
        for (const dy of [0.072, 0.217])
          b.rod('brass', 0xaf7944, [u, bottom + dy, front], [u, bottom + dy, front + 0.028], 0.0065)
        b.cylinder('brass', gold, u, bottom + 0.145, front + 0.028, 0.0065, 0.18, 0.0065, 10)
      }
    } else {
      for (let k = 0; k < 4; k++) {
        const y = Y - H * 0.5 + k * H * 0.25
        b.box('walnut', 0x8e643e, x, y + 0.016, face + depth * 0.5, unit, 0.032, depth)
        const top = y + 0.032,
          shelf = face + depth * 0.58
        const stocked = unit > 0.48 && H > 1.19 && depth > 0.298 && b.lib.clutter > 0.2
        if (!stocked) {
          if (unit > 0.21 && H > 0.78 && depth > 0.19)
            vase(b, x, top, shelf, 0.061, 0.127, k % 2 ? ivory : 0x887252)
        } else if (k === 2) {
          const u = x - unit * 0.21,
            v = shelf
          vase(b, u, top, v, 0.088, 0.157, 0x775135)
          const jug = x + unit * 0.19
          vase(b, jug, top, v, 0.08, 0.216, 0xcf9d60)
          b.cylinder('ceramic', 0x804934, jug, top + 0.182, v, 0.048, 0.008, 0.048)
          b.add('ceramic', 0x9d5e36, new T.TorusGeometry(0.042, 0.008, 5, 16), jug + 0.068, top + 0.132, v)
          // Scindapsus trails out over the shelf lip.
          for (let shoot = 0; shoot < 3; shoot++) {
            const start: [number, number, number] = [u, y + 0.164, v]
            let previous = start
            for (let t = 0; t < 10; t++) {
              const stem: [number, number, number] = [
                u + (shoot - 1) * 0.063 + 0.026 * Math.sin(t * 0.91 + shoot),
                y +
                  0.167 +
                  0.053 * Math.sin(Math.min(t * 0.91, Math.PI)) -
                  Math.max(0, t - 3) * (0.051 + shoot * 0.015),
                v + (depth * 0.42 + 0.054) * Math.min(1, t / 3) + 0.008 * b.random(),
              ]
              if (t) b.rod('leaf', 0x56722e, previous, stem, 0.0024, 0.0022, 4)
              previous = stem
              const sign = t % 2 ? 1 : -1
              b.add(
                'leaf',
                t % 3 ? 0x395222 : 0x758731,
                new T.SphereGeometry(1, 7, 5).scale(0.029, 0.049, 0.008),
                stem[0] + 0.021 * sign,
                stem[1] - 0.015,
                stem[2] + 0.01,
                -0.4 + 0.5 * b.random(),
                0.45 * sign,
                0.55 * sign,
              )
            }
          }
        } else if (k === 1) {
          for (let l = 0; l < 5; l++)
            b.lathe('ceramic', ivory, x + unit * 0.229, top + 0.016 * l, shelf, 0.118, 0.037, plate, 20)
          for (let l = 0; l < 3; l++)
            b.lathe(
              'ceramic',
              l === 1 ? 0x61817b : 0x315257,
              x - unit * 0.227,
              top + l * 0.024,
              shelf,
              0.089,
              0.066,
              [
                [0, 0],
                [0.46, 0],
                [0.82, 0.43],
                [1, 1],
                [0.92, 1],
                [0.41, 0.14],
                [0, 0.14],
              ],
              16,
            )
        } else if (k === 3) {
          // Cookbooks, foil spine rules and one wide stoneware vessel.
          const colours = [0x90472c, 0xe9cc97, 0x345053, 0xb36335, 0x49332b, 0xb39971]
          let edge = x - unit * 0.417
          for (const col of colours) {
            const thick = 0.023 + b.random() * 0.011,
              high = 0.181 + b.random() * 0.061
            const center = edge + thick / 2,
              lip = shelf + 0.084 + b.random() * 0.012
            b.box('walnut', col, center, top + high / 2, lip - 0.083, thick, high, 0.166)
            for (const dy of [0.021, high - 0.026])
              b.box('brass', gold, center, top + dy, lip + 0.0007, thick * 0.89, 0.004, 0.0014)
            edge += thick + 0.001
          }
          vase(b, x + unit * 0.246, top, shelf, 0.098, 0.153, 0xd4b795)
        } else {
          // Glazed tea caddies with turned wooden lids.
          const enamel = [0x325357, 0xe1c79b, 0x9e4829]
          for (let j = 0; j < 3; j++) {
            const u = x + (j - 1) * unit * 0.31,
              height = 0.192 - j * 0.028
            b.lathe(
              'ceramic',
              enamel[j],
              u,
              top,
              shelf,
              0.068,
              height,
              [
                [0, 0],
                [0.88, 0],
                [1, 0.044],
                [1, 0.92],
                [0.87, 0.975],
                [0.87, 1],
              ],
              18,
            )
            b.cylinder('walnut', 0x94552f, u, top + height + 0.008, shelf, 0.065, 0.016, 0.061)
            b.cylinder('brass', gold, u, top + height + 0.024, shelf, 0.012, 0.016, 0.016, 10)
            b.box('brass', gold, u, top + height * 0.55, shelf + 0.067, 0.048, 0.025, 0.004)
          }
        }
      }
    }
  }
  // Grazing light from under the uppers. The illuminated splashback uses
  // a local vertex falloff, independent of the three active point lights.
  const wash = new T.PlaneGeometry(w - 0.004, 0.61, 12, 12)
  const channels = []
  for (let i = 0; i < wash.attributes.position.count; i++) {
    const u = wash.attributes.uv.getX(i),
      v = wash.attributes.uv.getY(i)
    const lamp = (0.047 + 0.433 * v ** 2.5) * (0.61 + 0.39 * Math.sin(Math.PI * u) ** 0.43)
    channels.push(lamp, lamp * 0.44, lamp * 0.134)
  }
  wash.setAttribute('color', new T.Float32BufferAttribute(channels, 3))
  const pool = new T.Mesh(
    wash,
    new T.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  pool.position.set(0, h + 0.317, face + 0.0254)
  pool.userData.pickThrough = true
  b.parent.add(pool)
  if (b.lib.clutter > 0.3 && w > 1.06 && d > 0.53) {
    if (oven) {
      const x = -w * 0.394,
        z = face + 0.12
      for (let i = 0; i < 2; i++) {
        const X = x + i * 0.092
        b.cylinder('walnut', i ? 0xb18656 : 0x61422c, X, h + 0.063, z, 0.037, 0.126, 0.041, 12)
        b.cylinder('steel', gold, X, h + 0.128, z, 0.026, 0.008, 0.031)
        b.sphere('walnut', i ? 0xb18656 : 0x61422c, X, h + 0.165, z, 0.036, 0.038, 0.036, 10)
      }
    } else if (w > 1.65) {
      // Rounded paddle boards lean on the splashback. Shape the grip and its
      // hanging hole as part of the same slab so there is no seam at the neck.
      for (let i = 0; i < 2; i++) {
        const x = w * 0.326 + i * 0.104,
          z = face + 0.089 + i * 0.039
        const high = 0.338 - i * 0.091,
          edge = 0.124 - 0.016 * i
        if (!posFree(b, x, z - 0.023, edge + 0.004, 0.043)) continue
        const board = new T.Shape()
        board.moveTo(-edge + 0.024, 0)
        board.lineTo(edge - 0.024, 0)
        board.quadraticCurveTo(edge, 0, edge, 0.024)
        board.lineTo(edge, high - 0.05)
        board.bezierCurveTo(edge, high + 0.022, 0.024, high - 0.033, 0.024, high + 0.026)
        board.lineTo(0.024, high + 0.079)
        board.bezierCurveTo(0.024, high + 0.111, -0.024, high + 0.111, -0.024, high + 0.079)
        board.lineTo(-0.024, high + 0.026)
        board.bezierCurveTo(-0.024, high - 0.033, -edge, high + 0.022, -edge, high - 0.05)
        board.lineTo(-edge, 0.024)
        board.quadraticCurveTo(-edge, 0, -edge + 0.024, 0)
        const hole = new T.Path()
        hole.absarc(0, high + 0.074, 0.0115, 0, tau, true)
        board.holes.push(hole)
        const slab = new T.ExtrudeGeometry(board, {
          depth: 0.021,
          bevelThickness: 0.002,
          bevelSize: 0.002,
          bevelSegments: 1,
          curveSegments: 6,
        }).translate(0, 0, -0.0105)
        b.add('walnut', i ? 0x804124 : 0xc89255, slab, x, h + 0.0032, z, -0.11)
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
