import * as T from 'three'
import { Batch, detail, ivory, walnut, gold, tau, type Vec } from './collection-mesh.js'

// Number of fronds, branch length, blade width, bow and point exponent.
const profiles: Record<string, [number, number, number, number, number]> = {
  strelitzia: [14, 0.72, 0.189, 0.15, 0.65],
  ficus: [29, 0.39, 0.163, 0.046, 0.33],
  monstera: [17, 0.58, 0.316, 0.155, 0.62],
  sansevieria: [29, 0.835, 0.055, 0.021, 0.36],
  bamboo: [38, 0.31, 0.051, 0.056, 0.71],
  fern: [27, 0.645, 0.138, 0.26, 0.81],
  olive: [87, 0.194, 0.037, 0.023, 0.82],
  areca: [21, 0.865, 0.211, 0.218, 0.76],
  ivy: [39, 0.286, 0.149, 0.063, 0.76],
  aloe: [24, 0.67, 0.096, 0.023, 0.24],
  anthurium: [20, 0.477, 0.224, 0.081, 0.56],
  calathea: [25, 0.627, 0.171, 0.112, 0.58],
  spathiphyllum: [19, 0.52, 0.153, 0.102, 0.58],
  yucca: [36, 0.44, 0.066, 0.081, 0.62],
  banana: [14, 0.76, 0.213, 0.17, 0.57],
}

export function leafy(b: Batch) {
  const { w, h, d, o, lib, random: r } = b
  const name = o.asset!.slice(6)
  const [count, length, width, drape, tip] = profiles[name]
  const tree = ['ficus', 'olive', 'bamboo', 'yucca'].includes(name)
  const spear = ['aloe', 'sansevieria'].includes(name)
  const cut = ['fern', 'areca'].includes(name)
  const small = h < 1
  const pot = Math.min(w, d) * 0.465,
    high = Math.min(pot * 1.78, h * 0.308)
  const hue = o.color ?? (tree ? 0x655343 : spear ? 0xac6546 : small ? 0xb7af97 : 0xb09272)
  // Outer section, rolled rim and return share the same root level as the stems.
  const top = high * 0.933
  b.lathe(o.material ?? 'ceramic', hue, 0, 0.008, 0, pot, high, [
    [0, 0],
    [0.71, 0],
    [0.759, 0.041],
    [0.853, 0.36],
    [0.953, 0.881],
    [0.985, 0.912],
    [1, 0.99],
    [0.973, 1],
    [0.916, 1],
    [0.9, 0.951],
    [0.82, 0.81],
  ])
  b.cylinder('ceramic', hue, 0, 0.012, 0, pot * 0.865, 0.019, pot * 0.92, 25)
  b.cylinder('ceramic', 0x423221, 0, top - 0.004, 0, pot * 0.913, 0.023, pot * 0.906)
  b.cylinder('ceramic', 0x865535, 0, high * 0.822, 0, pot * 0.95, 0.009)
  const rocks = detail(b.parent, o, lib, 3)
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39,
      dist = pot * (0.277 + r() * 0.512)
    rocks.sphere(
      'ceramic',
      i % 3 ? 0x776553 : 0xc8b7a3,
      Math.sin(a) * dist,
      top + 0.011,
      Math.cos(a) * dist,
      0.013,
      0.008,
      0.01,
      5,
    )
  }
  rocks.build()
  const pivot = new T.Group()
  b.parent.add(pivot)
  pivot.position.y = top
  const crown = lib.batch(pivot, o)
  const rise = h - top
  const trunkColor = tree ? 0x695032 : 0x53712c
  const stemWidth = (tree ? 0.012 : 0.006) * Math.min(1, h)
  const trunk = tree ? 3 : 1
  for (let j = 0; j < trunk; j++) {
    const start = [Math.sin(j * 2.4) * pot * 0.24, 0, Math.cos(j * 2.4) * pot * 0.24] as Vec
    if (tree)
      crown.rod(
        'leaf',
        trunkColor,
        start,
        [start[0] * 2.05, rise * 0.905, start[2] * 2.05],
        stemWidth * 1.62,
        stemWidth * 0.532,
      )
  }
  const span = Math.min(w, d) * 0.81
  const baseColor = new T.Color(name === 'olive' ? 0x747642 : spear ? 0x3e5e30 : 0x405e25)
  for (let i = 0; i < count; i++) {
    const a = i * 2.39996323 + r() * 0.36
    const spread = i / (count - 1),
      upright = 1 - spread
    const yaw = Math.sin(a),
      cos = Math.cos(a),
      endY = rise * (1 - (tree ? 0.552 : 0.68) * spread)
    const dist = span * (0.322 + 0.68 * Math.sqrt(spread)) * (0.837 + r() * 0.162)
    const len = rise * length * (0.415 + r() * 0.176)
    const baseY = spear ? 0 : Math.max(0, endY - len * (0.27 + 0.71 * upright))
    const from = tree
      ? new T.Vector3(
          Math.sin((i % 3) * 2.4) * pot * 0.24 * (1 + baseY / rise),
          baseY,
          Math.cos((i % 3) * 2.4) * pot * 0.24 * (1 + baseY / rise),
        )
      : new T.Vector3(yaw * pot * 0.2, 0, cos * pot * 0.2)
    const tipRadius = dist * (tree ? 0.58 : spear ? 0.227 : cut ? 0.111 : 0.331)
    const X = yaw * tipRadius,
      Z = cos * tipRadius
    if (!spear) crown.rod('leaf', trunkColor, from.toArray(), [X, baseY, Z], stemWidth, stemWidth * 0.416, 5)
    const rows = cut ? 20 : name === 'monstera' ? 18 : tree ? 6 : 11
    const cols = tree ? 2 : 4
    const geom = new T.PlaneGeometry(1, 1, cols, rows)
    const { position: p, uv } = geom.attributes
    const colors = []
    const bladeWidth = Math.min(width * h * (0.461 + r() * 0.189), span * 0.632)
    const tint = baseColor.clone().offsetHSL((r() - 0.5) * 0.045, (r() - 0.5) * 0.17, (r() - 0.4) * 0.058)
    for (let j = 0; j < p.count; j++) {
      const u = uv.getX(j) * 2 - 1,
        v = uv.getY(j)
      const ridge = 1 - Math.abs(u)
      let edge = Math.max(0.012, Math.pow(Math.max(0, Math.sin(v * Math.PI)), tip))
      if (cut) edge *= j % (2 * (cols + 1)) < cols + 1 ? 0.16 : 1
      if (name === 'monstera' && v < 0.8) edge *= Math.round(v * rows) % 3 === 1 ? 0.44 : 1
      const lateral = u * bladeWidth * edge
      const rad = tipRadius + (dist - tipRadius) * v + 0.032 * h * ridge * Math.sin(v * Math.PI)
      const sag = rise * drape * Math.sin(Math.PI * v) * (0.191 + spread * 0.609)
      const y = baseY + (endY - baseY) * v + sag + bladeWidth * (ridge - 0.6) * 0.3 * edge
      p.setXYZ(j, yaw * rad + cos * lateral, Math.min(rise, y), cos * rad - yaw * lateral)
      const vein = ridge > 0.98
      const lit = (0.64 + 0.48 * v) * (vein ? 1.49 : 1) * (0.928 + 0.105 * Math.cos(v * 37))
      const stripe = (name === 'calathea' || name === 'sansevieria') && Math.abs(u) > 0.83
      colors.push(tint.r * lit * (stripe ? 2 : 1), tint.g * lit * (stripe ? 1.69 : 1), tint.b * lit)
      uv.setXY(j, u * 0.5 + 0.5, v)
    }
    geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geom.computeVertexNormals()
    crown.add('leaf', 0xffffff, geom)
    if (i < 3 && (name === 'anthurium' || name === 'spathiphyllum')) {
      crown.sphere('leaf', name === 'anthurium' ? 0xc35434 : ivory, X, endY * 0.96, Z, 0.041, 0.087, 0.021)
      crown.sphere('leaf', gold, X, endY * 0.99, Z + 0.022, 0.009, 0.056, 0.008)
    }
  }
  crown.build()
  // Excite the crown only while the player moves through its neighbourhood.
  // The decaying impulse bends the leaves about the root ball, never the pot.
  const eye = new T.Vector3(),
    old = new T.Vector3()
  let awake = false,
    dx = 0,
    dz = 0,
    x = 0,
    z = 0
  lib.steps.push((dt, camera) => {
    camera.getWorldPosition(eye)
    const a = eye.x - o.at[0],
      c = eye.z - o.at[1],
      range = span + 0.742
    const weight = Math.max(0, 1 - Math.hypot(a, c) / range)
    const velocity = awake ? Math.min(0.2, eye.distanceTo(old)) : 0
    old.copy(eye)
    awake = true
    if (!weight && Math.abs(dx) + Math.abs(dz) + Math.abs(x) + Math.abs(z) < 0.00001) return
    const t = Math.min(0.033, Math.max(0, dt))
    const impulse = velocity * weight * 7.7
    dx += (-71 * x - 9 * dx) * t - impulse * c
    dz += (-71 * z - 9 * dz) * t + impulse * a
    pivot.rotation.x = x = T.MathUtils.clamp(x + dx * t, -0.082, 0.082)
    pivot.rotation.z = z = T.MathUtils.clamp(z + dz * t, -0.082, 0.082)
  })
}
