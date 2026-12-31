import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Prop } from './types.js'

/** One local frame for the grip solver, the collider and the rendered prop. */
export function makeProp(spec: Prop) {
  const g = new T.Group()
  g.userData.loftId = spec.id
  const [w, h, d] = spec.size
  const metal = '#a78551',
    ink = '#262728',
    paper = '#e9d8b8'
  function add(geo: T.BufferGeometry, x: number, y: number, z: number, color: string, shiny = false) {
    const m = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({ color, roughness: shiny ? 0.25 : 0.63, metalness: shiny ? 0.52 : 0 }),
    )
    m.position.set(x, y, z)
    g.add(m)
    return m
  }
  function box(
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
    color: string,
    round = 0.003,
  ) {
    return add(
      new RoundedBoxGeometry(a, b, c, 2, Math.min(round, a * 0.4, b * 0.4, c * 0.4)),
      x,
      y,
      z,
      color,
      color === metal,
    )
  }
  function cylinder(x: number, y: number, z: number, r: number, len: number, color: string, axisZ = false) {
    const mesh = add(new T.CylinderGeometry(r, r, len, 36), x, y, z, color, true)
    if (axisZ) mesh.rotation.x = Math.PI / 2
    return mesh
  }
  if (spec.kind === 'bottle') {
    const points = [
      [0, -0.5],
      [0.4, -0.5],
      [0.485, -0.477],
      [0.5, -0.415],
      [0.5, 0.116],
      [0.474, 0.174],
      [0.263, 0.239],
      [0.193, 0.29],
      [0.19, 0.44],
      [0, 0.44],
    ]
    const body = add(
      new T.LatheGeometry(
        points.map(([r, y]) => new T.Vector2(w * r, y * h)),
        40,
      ),
      0,
      0,
      0,
      spec.color ?? '#395442',
      true,
    )
    body.scale.z = d / w
    for (const [y, r, len, c] of [
      [0.45, 0.232, 0.1, metal],
      [-0.17, 0.504, 0.372, paper],
      [-0.27, 0.506, 0.052, '#743821'],
      [-0.02, 0.505, 0.01, metal],
    ] as const)
      cylinder(0, y * h, 0, w * r, len * h, c).scale.z = d / w
    cylinder(0, -h * 0.126, d * 0.502, w * 0.202, 0.0015, metal, true)
  } else if (spec.kind === 'mug') {
    const c = spec.color ?? '#b05933',
      cx = -w * 0.14
    const bowl = add(
      new T.LatheGeometry(
        [
          [0, -0.5],
          [0.38, -0.5],
          [0.46, -0.44],
          [0.5, 0.47],
          [0.48, 0.5],
          [0.445, 0.5],
          [0.45, 0.46],
          [0.414, -0.395],
          [0, -0.396],
        ].map(([r, y]) => new T.Vector2(r * d, y * h)),
        40,
      ),
      cx,
      0,
      0,
      c,
    )
    bowl.scale.x = (w * 0.72) / d
    const handle = add(new T.TorusGeometry(1, 0.245, 10, 30, Math.PI), w * 0.2, 0, 0, c)
    handle.scale.set(w * 0.236, h * 0.282, 0.026)
    handle.rotation.z = -Math.PI / 2
    cylinder(cx, h * 0.32, 0, d * 0.423, h * 0.025, '#3f2112').scale.x = (w * 0.72) / d
  } else if (spec.kind === 'book') {
    const c = spec.color ?? '#225058'
    box(0, 0, 0, w * 0.966, h * 0.82, d * 0.966, paper)
    for (const s of [-1, 1]) box(0, s * h * 0.455, 0, w, h * 0.09, d, c)
    box(-w * 0.474, 0, 0, w * 0.052, h, d, c)
    for (const z of [-0.35, -0.27, 0.31])
      box(0.02 * w, h * 0.5, z * d, w * (z < -0.3 ? 0.64 : 0.42), 0.001, d * 0.013, metal)
    add(new T.TorusGeometry(w * 0.18, 0.0012, 6, 40), 0, h * 0.5, 0, metal, true).rotation.x = Math.PI * 0.5
  } else if (spec.kind === 'camera') {
    box(0, -h * 0.035, d * 0.25, w, h * 0.82, d * 0.5, spec.color ?? ink, 0.009)
    box(w * 0.391, -h * 0.07, d * 0.09, 0.207 * w, h * 0.76, d * 0.31, ink, 0.012)
    box(0, h * 0.37, d * 0.261, w * 0.34, h * 0.26, d * 0.435, ink)
    for (const side of [-1, 1])
      cylinder(side * w * 0.344, h * 0.41, d * 0.24, w * 0.087, h * 0.11, side === 1 ? metal : ink)
    box(0, -0.07 * h, 0.505 * d, 0.64 * w, 0.57 * h, 0.003, '#142d35')
    for (let j = 0; j < 7; j++)
      cylinder(
        0,
        -h * 0.024,
        -d * (0.033 + 0.069 * j),
        Math.min(w * 0.26, h * 0.412) * (j % 2 ? 0.94 : 1),
        d * 0.072,
        j === 1 ? metal : j % 2 ? '#4a4641' : ink,
        true,
      )
    cylinder(0, -h * 0.024, -0.485 * d, h * 0.321, 0.003, '#253b45', true)
    for (let j = 0; j < 3; j++)
      cylinder(w * 0.395, (0.19 - 0.2 * j) * h, d * 0.51, 0.029 * w, 0.003, j ? ink : metal, true)
  } else {
    box(0, 0, 0, w * 0.971, h * 0.961, d * 0.969, spec.color ?? '#93643c', 0.007)
    for (const i of [-1, 1]) {
      box(0, i * h * 0.446, 0, w, h * 0.108, d, '#533729')
      for (const j of [-1, 1]) box(i * w * 0.462, 0, j * d * 0.467, w * 0.076, h, d * 0.066, '#674127')
      box(0, h * 0.159, i * d * 0.487, w * 0.31, h * 0.091, d * 0.026, '#37261d')
    }
  }
  return g
}
