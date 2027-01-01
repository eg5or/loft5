import * as T from 'three'
import { footprint, inside } from './layout.js'
import { Batch, detail, ivory, gold, seedFor, tau, type Vec } from './collection-mesh.js'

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

// A rough, recessed bed stays visible at every distance. The outer ring
// overlaps the inner wall of the pot and darkens in the shade of its lip.
function substrate(b: Batch, pot: number, top: number) {
  const rand = seedFor('soil/' + b.o.id, b.lib.world.plan.seed)
  const pos = [0, pot * 0.03, 0]
  const colors = [0.64, 0.52, 0.46]
  const indices = []
  const sides = 20
  for (let ring = 0; ring < 3; ring++) {
    for (let i = 0; i < sides; i++) {
      const a = ((i + ring * 0.36) * tau) / sides
      const radius = pot * (ring === 2 ? 0.914 : 0.26 + 0.32 * ring + rand() * 0.09)
      const height = pot * (0.008 + 0.024 * rand())
      pos.push(Math.sin(a) * radius, height, Math.cos(a) * radius)
      const value = (0.58 + rand() * 0.85) * (ring === 2 ? 0.36 : 1)
      colors.push(value, value * (0.73 + rand() * 0.36), value * 0.81)
      const j = 1 + ring * sides + i
      const k = 1 + ring * sides + ((i + 1) % sides)
      if (!ring) indices.push(0, j, k)
      else indices.push(j - sides, j, k - sides, k - sides, j, k)
    }
  }
  const soil = new T.BufferGeometry()
  soil.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  soil.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  soil.setIndex(indices)
  soil.computeVertexNormals()
  b.add('plaster', 0x513927, soil, 0, top, 0)

  // Scatter small clusters of bark, porous clay and pale perlite. Each
  // cluster consumes one plant RNG sample, keeping the crown seed stable.
  const chips = detail(b.parent, b.o, b.lib, 3)
  for (let i = 0; i < 18; i++) {
    const a = i * 2.39
    const dist = pot * (0.29 + b.random() * 0.47)
    for (let k = 0; k < 3; k++) {
      const size = pot * (0.046 + rand() * 0.048) * (1 - 0.29 * k)
      const flake = new T.OctahedronGeometry(1).scale(size, size * (k ? 0.62 : 0.33), size * (k ? 0.82 : 0.5))
      const x = Math.sin(a) * dist + pot * (rand() - 0.5) * 0.13
      const z = Math.cos(a) * dist + pot * (rand() - 0.5) * 0.13
      const hue = k === 2 && rand() > 0.54 ? 0xb9a892 : k === 1 ? 0x815439 : 0x65402b
      chips.add('plaster', hue, flake, x, top + pot * 0.021, z, 0, rand() * tau, (rand() - 0.5) * 0.42)
    }
  }
  chips.build()
}

// A broad leaf grows from a tapered, sheathing stalk. Three open spans
// share the crown material. The top ring meets the foot of the midrib.
function petiole(crown: Batch, root: T.Vector3, x: number, y: number, z: number, radius: number) {
  const stalk = new T.CylinderGeometry(radius * 0.53, radius, 1, 6, 3, true)
  const p = stalk.attributes.position
  const colors = []
  const tint = new T.Color(0x779442)
  for (let j = 0; j < p.count; j++) {
    const t = p.getY(j) + 0.5
    const lean = t * (0.32 + t * 0.68)
    const shade = (0.43 + t * 0.69) * (1 + 0.18 * Math.cos((j * tau) / 6))
    colors.push(tint.r * shade, tint.g * shade, tint.b * shade)
    p.setXYZ(j, p.getX(j) + root.x + (x - root.x) * lean, t * y, p.getZ(j) + root.z + (z - root.z) * lean)
  }
  stalk.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  stalk.computeVertexNormals()
  crown.add('leaf', 0xffffff, stalk)
}

// Concentrate the existing transverse segments around the central rib.
const bladeSections = [-1, -0.83, -0.43, -0.048, 0, 0.048, 0.43, 0.83, 1]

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
  // One continuous profile includes the saucer, foot and rolled edge.
  // Default unglazed clay shares the matte grain of the planting bed.
  const top = high * 0.933
  b.lathe(o.material ?? 'plaster', hue, 0, 0.002, 0, pot, high, [
    [0, 0],
    [0.81, 0],
    [0.89, 0.018],
    [0.922, 0.064],
    [0.88, 0.064],
    [0.852, 0.029],
    [0.718, 0.029],
    [0.75, 0.078],
    [0.853, 0.36],
    [0.953, 0.881],
    [0.985, 0.912],
    [1, 0.99],
    [0.973, 1],
    [0.916, 1],
    [0.9, 0.951],
    [0.82, 0.81],
  ])
  substrate(b, pot, top)
  const pivot = new T.Group()
  b.parent.add(pivot)
  pivot.position.y = top
  const crown = lib.batch(pivot, o)
  const rise = h - top
  const bamboo = name === 'bamboo',
    fig = name === 'ficus',
    olive = name === 'olive'
  const trunkColor = tree ? (bamboo ? 0x808340 : 0x695032) : 0x53712c
  const stemWidth = (tree && !bamboo ? 0.008 : cut || name === 'monstera' ? 0.009 : 0.0058) * Math.min(1, h)
  const roots: Vec[][] = []
  const startAngle = r() * tau
  if (tree) {
    const stems = bamboo ? 5 : fig ? 2 : 3
    for (let i = 0; i < stems; i++) {
      const branch: Vec[] = []
      const a = (i * tau) / stems + startAngle
      const length = rise * (i === 0 ? 0.92 : 0.63 + r() * 0.26)
      const lean = bamboo ? 0.25 : 0.63
      const base = pot * (bamboo ? 0.28 : 0.12)
      const radius = stemWidth * (bamboo ? 1.26 : fig ? 2.45 : 1.88)
      const divisions = bamboo ? 8 : 4
      for (let j = 0; j <= divisions; j++) {
        const f = j / divisions
        const reach = base + pot * (lean * f + r() * 0.091)
        const node: Vec = [Math.sin(a + f * 0.23) * reach, length * f, Math.cos(a + f * 0.23) * reach]
        branch.push(node)
        if (j > 0) {
          crown.rod(
            'leaf',
            trunkColor,
            branch[j - 1],
            node,
            radius * (1 - (0.48 * (j - 1)) / divisions),
            radius * (1 - 0.48 * f),
            6,
          )
          if (bamboo)
            crown.cylinder('leaf', 0x624925, node[0], node[1], node[2], radius * 1.12, 0.011, radius * 1.3, 6)
        }
      }
      roots.push(branch)
    }
  }
  function fork(i: number, height: number) {
    const axis = roots[i % roots.length]
    const t = T.MathUtils.clamp(height / axis[axis.length - 1][1], 0, 0.9999) * (axis.length - 1)
    const a = axis[Math.floor(t)],
      b = axis[Math.floor(t) + 1]
    return new T.Vector3(...a).lerp(new T.Vector3(...b), t % 1)
  }
  const uprightBlade = name === 'strelitzia' || name === 'banana'
  const span = Math.min(w, d) * (spear ? 0.74 : uprightBlade ? 1.48 : cut ? 1.19 : 1.03)
  const baseColor = new T.Color(
    olive ? 0x737749 : bamboo ? 0x59682a : fig ? 0x385224 : spear ? 0x3e5e30 : 0x405e25,
  )
  if (uprightBlade) baseColor.set(0x52773b)
  for (let i = 0; i < count; i++) {
    // Broad leaves emerge in a fan, tree leaves grow on off-axis forks.
    const a =
      startAngle +
      (uprightBlade ? Math.PI * i + Math.floor(i / 2) * 1.13 + r() * 0.43 : i * 2.39996323 + r() * 0.49)
    const spread = i / (count - 1),
      upright = 1 - spread
    const yaw = Math.sin(a),
      cos = Math.cos(a)
    const level = 1 - (fig ? 0.473 : bamboo ? 0.721 : tree ? 0.57 : uprightBlade ? 0.58 : 0.68) * spread
    const endY = rise * Math.min(0.999, level + (r() - 0.47) * 0.114)
    const reach = uprightBlade ? 0.218 + 0.881 * Math.sqrt(spread) : 0.284 + 0.745 * Math.sqrt(spread)
    const dist = span * reach * (0.766 + r() * 0.266)
    const len = rise * length * (0.415 + r() * 0.176)
    const baseY = spear ? 0 : Math.max(0, endY - len * (0.27 + 0.71 * upright))
    const from = tree
      ? fork(i, baseY - rise * (0.028 + r() * 0.128))
      : new T.Vector3(yaw * pot * 0.2, 0, cos * pot * 0.2)
    const tipRadius = dist * (tree ? 0.4 + r() * 0.22 : spear ? 0.227 : cut ? 0.111 : 0.232 + r() * 0.16)
    const X = yaw * tipRadius,
      Z = cos * tipRadius
    if (uprightBlade) {
      from.multiplyScalar(0.85 + spread * 0.88)
      petiole(crown, from, X, baseY, Z, Math.min(h * 0.008, pot * 0.086) * (0.83 + spread * 0.31))
    } else if (!spear) {
      crown.rod('leaf', trunkColor, from.toArray(), [X, baseY, Z], stemWidth, stemWidth * 0.52, 5)
    }
    const rows = cut ? 20 : uprightBlade ? 13 : name === 'monstera' ? 18 : fig ? 8 : tree ? 6 : 11
    const cols = fig ? 4 : tree ? 2 : uprightBlade ? 8 : 4
    const geom = new T.PlaneGeometry(1, 1, cols, rows)
    const { position: p, uv } = geom.attributes
    const colors = []
    const bladeWidth = Math.min(width * h * ((uprightBlade ? 0.34 : 0.461) + r() * 0.189), span * 0.632)
    const curl = Math.sin(a * 7.7)
    const arch = rise * drape * (0.191 + spread * 0.609)
    const tint = baseColor.clone().offsetHSL((r() - 0.5) * 0.045, (r() - 0.5) * 0.17, (r() - 0.4) * 0.058)
    for (let j = 0; j < p.count; j++) {
      const u = uprightBlade ? bladeSections[j % (cols + 1)] : uv.getX(j) * 2 - 1,
        v = uv.getY(j)
      const ridge = 1 - Math.abs(u)
      let edge = Math.max(0.012, Math.pow(Math.max(0, Math.sin(v * Math.PI)), tip))
      if (cut) edge *= j % (2 * (cols + 1)) < cols + 1 ? 0.16 : 1
      if (name === 'monstera' && v < 0.8) edge *= Math.round(v * rows) % 3 === 1 ? 0.44 : 1
      if (fig) edge *= 0.714 + 0.285 * v + 0.153 * Math.cos(v * 10)
      if (bamboo) edge *= 1 - v * 0.57
      const vein = ridge > 0.98
      const sag = arch * Math.sin(Math.PI * v)
      const bow = (tree ? 0.034 : 0) * rise * v ** 3
      let lateral = curl * len * 0.13 * v * v
      let rad = tipRadius + (dist - tipRadius) * v
      let y = baseY + (endY - baseY) * v + sag - bow
      if (uprightBlade) {
        // Rotate the blade about the tangent to the arch. The two sides
        // cup towards the light, then roll separately towards their tips.
        const slope = endY - baseY + arch * Math.PI * Math.cos(Math.PI * v)
        const run = dist - tipRadius
        const norm = Math.hypot(slope, run)
        const twist = (0.4 + 0.57 * v) * curl + 0.19 * Math.sin(a + v * 5)
        const ripple = Math.sin(v * 18 + a + u * 2.4)
        const width = edge * bladeWidth * (0.91 + 0.055 * u * ripple)
        const fold = Math.abs(u) * 0.26 + (vein ? 0.025 : 0) + u * u * (0.09 * ripple - 0.17 * v)
        const offset = width * (fold * Math.cos(twist) + u * Math.sin(twist))
        lateral += width * (u * Math.cos(twist) - fold * Math.sin(twist))
        rad -= (offset * slope) / norm
        y += (offset * run) / norm
      } else {
        lateral += u * bladeWidth * edge
        rad += 0.032 * h * ridge * Math.sin(v * Math.PI)
        y += bladeWidth * ((ridge - 0.6) * 0.46 + curl * u * v * 0.91) * edge
      }
      p.setXYZ(j, yaw * rad + cos * lateral, Math.min(rise, y), cos * rad - yaw * lateral)
      const lit =
        (0.66 + 0.6 * v) * (vein ? 1.59 : 1) * (1 + 0.24 * u * curl) * (0.928 + 0.105 * Math.cos(v * 37))
      const stripe = (name === 'calathea' || name === 'sansevieria') && Math.abs(u) > 0.83
      const goldEdge = uprightBlade ? (vein ? 0.76 : 0.25 * u * u + spread * v ** 8) : 0
      colors.push(
        tint.r * lit * (stripe ? 2 : 1 + goldEdge),
        tint.g * lit * (stripe ? 1.69 : 1 + goldEdge * 0.24),
        tint.b * lit,
      )
      // The integer UV offset tags actual blades inside the shared stem
      // batch without a new attribute, material or draw.
      uv.setXY(j, 2.5 + u * 0.5, v)
    }
    geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geom.computeVertexNormals()
    crown.add('leaf', 0xffffff, geom)
    if (i < 3 && (name === 'anthurium' || name === 'spathiphyllum')) {
      crown.sphere('leaf', name === 'anthurium' ? 0xc35434 : ivory, X, endY * 0.96, Z, 0.041, 0.087, 0.021)
      crown.sphere('leaf', gold, X, endY * 0.99, Z + 0.022, 0.009, 0.056, 0.008)
    }
  }
  const foliage = crown.build().get('leaf')!
  // Fold the side of a crown near walls, window drapes or furniture. Keep source positions
  // so moving the pot back into the room restores the full span.
  const positions = foliage.geometry.attributes.position
  const rest = positions.array.slice()
  const plan = lib.world.plan
  let revision = -1
  const previous = plan.objects.map((item) => item.at)
  const sway = h > 1.3 ? 0.051 : 0.069
  function adapt() {
    if (revision === lib.world.revision) return
    const dirty = revision < 0 || plan.objects.some((item, i) => item.at !== previous[i])
    revision = lib.world.revision
    if (!dirty) return
    for (let i = 0; i < plan.objects.length; i++) previous[i] = plan.objects[i].at
    const room = plan.rooms.find((room) => inside(o.at, room))
    if (!room) return
    const angle = ((o.yaw ?? 0) * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle)
    // Each obstacle supplies a separating plane. For a low armchair
    // horizontal space opens up again above the back. A diagonal neighbour
    // only limits one side of the crown, not both sides of the corner.
    const limits = [
      { axis: 0, sign: -1, reach: o.at[0] - room.at[0] - 0.071, height: plan.height },
      { axis: 0, sign: 1, reach: room.at[0] + room.size[0] - o.at[0] - 0.071, height: plan.height },
      { axis: 1, sign: -1, reach: o.at[1] - room.at[1] - 0.071, height: plan.height },
      { axis: 1, sign: 1, reach: room.at[1] + room.size[1] - o.at[1] - 0.071, height: plan.height },
    ]
    const wallOffsets = limits.map((edge) => edge.reach + 0.071)
    for (const window of plan.windows ?? []) {
      if (window.room !== room.id) continue
      const index = { west: 0, east: 1, north: 2, south: 3 }[window.side]
      const e = limits[index],
        k = 1 - e.axis,
        dist = Math.abs(o.at[k] - room.at[k] - window.offset)
      if (dist > window.width * 0.5 + span) continue
      const nearDrape =
        window.width >= 1.6 && window.sill <= 0.6 && Math.abs(dist - window.width * 0.5) < span + 0.47
      e.reach = Math.min(e.reach, wallOffsets[index] - (nearDrape ? 0.262 : 0.119))
    }
    for (const other of plan.objects) {
      if (other.id === o.id) continue
      const box = footprint(other)
      const dx = box.x - o.at[0],
        dz = box.z - o.at[1]
      const rx = Math.abs(dx) - box.width * 0.5,
        rz = Math.abs(dz) - box.depth * 0.5
      if (Math.max(rx, rz) > span + 0.3) continue
      const tall = other.asset?.startsWith('kitchen.') && !other.asset.endsWith('.island')
      limits.push({
        axis: rx >= rz ? 0 : 1,
        sign: Math.sign(rx >= rz ? dx : dz),
        reach: Math.max(rx, rz) - 0.032,
        height: tall ? plan.height : other.size[1],
      })
    }
    function bend(v: number, k: 0 | 1, y: number) {
      let left = Infinity,
        right = Infinity
      for (const edge of limits) {
        if (edge.axis !== k) continue
        const overhead = Math.max(0, top + y - edge.height - 0.113)
        const reach = edge.reach + overhead * 0.93
        if (edge.sign < 0) left = Math.min(left, reach)
        if (edge.sign > 0) right = Math.min(right, reach)
      }
      // A fan by a curtain grows out into the room. Keep its roots fixed
      // and leave clearance for the entire crown, including the sway arc.
      if (uprightBlade) v += (Math.min(span, right) - Math.min(span, left)) * 0.47 * (y / rise)
      const max = Math.max(0.041, (v < 0 ? left : right) - (y + 0.13) * sway)
      return Math.abs(v) < max * 0.59
        ? v
        : Math.sign(v) * max * (0.59 + 0.41 * Math.tanh((Math.abs(v) / max - 0.59) / 0.41))
    }
    for (let i = 0; i < positions.count; i++) {
      const x = rest[i * 3],
        y = rest[i * 3 + 1],
        z = rest[i * 3 + 2]
      const a = bend(c * x - s * z, 0, y),
        b = bend(c * z + s * x, 1, y)
      positions.setXYZ(i, a * c + b * s, y, b * c - a * s)
    }
    positions.needsUpdate = true
    foliage.geometry.computeVertexNormals()
    foliage.geometry.computeBoundingSphere()
    foliage.geometry.computeBoundingBox()
  }
  adapt()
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
    adapt()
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
    pivot.rotation.x = x = T.MathUtils.clamp(x + dx * t, -sway, sway)
    pivot.rotation.z = z = T.MathUtils.clamp(z + dz * t, -sway, sway)
  })
}
