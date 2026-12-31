import * as T from 'three'
import { segment } from './architecture.js'
import { inside } from './layout.js'
import type { World } from './world.js'
import type { XZ } from './types.js'

export function slabFace(points: XZ[], ceiling: boolean) {
  // ShapeGeometry triangulates concave outlines in XY. Use opposite windings
  // on the ceiling so no double-sided floor material is needed.
  const path = new T.Shape(points.map(([x, z]) => new T.Vector2(x, ceiling ? z : -z)))
  const shape = new T.ShapeGeometry(path)
  shape.rotateX(ceiling ? Math.PI / 2 : -Math.PI / 2)
  return shape
}

type Block = (
  parent: T.Object3D,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  color: string,
  round?: number,
) => T.Mesh
export function architectureMesh(
  world: World,
  scene: T.Scene,
  box: Block,
  mat: (color: string) => T.MeshStandardMaterial,
) {
  const ticks: Array<() => void> = []
  const ink = '#332e2b',
    brass = '#bf9256',
    wood = '#80472c'
  function group(x: number, z: number, y: number, yaw: number, surface: string) {
    const g = new T.Group()
    g.userData.zone = world.plan.rooms.find((r) => inside([x, z], r))?.id
    g.userData.surface = surface
    g.position.set(x, y, z)
    g.rotation.y = yaw
    scene.add(g)
    return g
  }
  for (const p of world.structure.pieces) {
    if (p.kind === 'arch' || p.kind === 'guard' || p.kind === 'lift') continue
    const g = group(
      p.x,
      p.z,
      p.base,
      p.yaw,
      p.kind === 'deck' ? 'wood' : p.kind === 'rail' ? 'brass' : 'plaster',
    )
    const h = p.top - p.base,
      w = p.width,
      d = p.depth
    if (p.kind === 'column') {
      const geo = new T.CylinderGeometry(w / 2, w / 2, h, 40)
      const core = new T.Mesh(geo, mat(p.color))
      core.position.y = h / 2
      g.add(core)
      if (h > 0.3) {
        for (const y of [0.052, h - 0.052]) {
          const collar = new T.Mesh(new T.CylinderGeometry(w * 0.51, w * 0.51, 0.032, 40), mat(brass))
          collar.position.y = y
          collar.userData.surface = 'brass'
          g.add(collar)
        }
      }
    } else if (p.kind === 'rail') {
      const count = Math.ceil(w / 0.125),
        bar = Math.min(0.016, d * 0.62)
      for (let j = 0; j <= count; j++) box(g, (j / count - 0.5) * w, h * 0.5, 0, bar, h, bar, p.color)
      box(g, 0, h * 0.07, 0, w, 0.026, d * 0.8, p.color)
      box(g, 0, h - 0.028, 0, w + 0.006, 0.056, d + 0.02, wood, 0.008).userData.surface = 'wood'
      box(g, 0, h - 0.065, 0, w, 0.018, d, brass)
    } else {
      box(g, 0, h / 2, 0, w, h, d, p.color)
      if (p.kind === 'deck' && h > 0.065) {
        for (const s of [-1, 1]) {
          box(g, 0, h - 0.028, (s * d) / 2, w, 0.026, 0.008, wood)
          box(g, (s * w) / 2, h - 0.028, 0, 0.008, 0.026, d, wood)
          box(g, 0, h - 0.05, (s * d) / 2, w, 0.008, 0.006, brass).userData.surface = 'brass'
        }
      }
    }
  }
  for (const p of world.plan.architecture?.partitions ?? []) {
    if (!p.arch) continue
    const { x, z, yaw, depth } = segment(p.points[0], p.points[1], p.width ?? 0.11)
    const { width: w, shoulder: y, rise: h } = p.arch
    const base = p.base ?? 0,
      top = p.height ?? world.plan.height - base
    const g = group(x, z, base, yaw, 'plaster')
    const profile = new T.Shape()
    profile.moveTo(-w / 2, y)
    profile.absellipse(0, y, w / 2, h, Math.PI, 0, true)
    profile.lineTo(w / 2, top)
    profile.lineTo(-w / 2, top)
    profile.closePath()
    const arch = new T.Mesh(
      new T.ExtrudeGeometry(profile, { depth, bevelEnabled: false, curveSegments: 36 }),
      mat(p.color ?? '#e5d6c3'),
    )
    arch.position.z = -depth / 2
    g.add(arch)
    const path = new T.CurvePath<T.Vector3>()
    path.add(new T.LineCurve3(new T.Vector3(-w / 2, 0, 0), new T.Vector3(-w / 2, y, 0)))
    const curve = Array.from({ length: 41 }, (_, j) => {
      const a = (j * Math.PI) / 40
      return new T.Vector3(-w * 0.5 * Math.cos(a), y + h * Math.sin(a), 0)
    })
    path.add(new T.CatmullRomCurve3(curve))
    path.add(new T.LineCurve3(new T.Vector3(w / 2, y, 0), new T.Vector3(w / 2, 0, 0)))
    const trim = new T.TubeGeometry(path, 140, 0.014, 8, false)
    for (const sign of [-1, 1]) {
      const pipe = new T.Mesh(trim, mat(brass))
      pipe.position.z = sign * (depth * 0.5 + 0.002)
      pipe.userData.surface = 'brass'
      g.add(pipe)
    }
  }
  for (const lift of world.structure.lifts) {
    const q = lift.platform,
      w = q.width,
      d = q.depth
    const floor = group(q.x, q.z, 0, 0, 'wood')
    floor.name = lift.id
    floor.userData.loftId = lift.id
    box(floor, 0, -0.045, 0, w, 0.1, d, q.color)
    for (const s of [-1, 1]) {
      box(floor, 0, 0.006, s * (d / 2 - 0.034), w - 0.024, 0.003, 0.045, brass)
      box(floor, s * (w / 2 - 0.034), 0.006, 0, 0.045, 0.003, d - 0.12, brass)
    }
    const rails = group(q.x, q.z, 0, 0, 'brass')
    rails.userData.loftId = lift.id
    for (const s of [-1, 1]) {
      const h = lift.max + 1.55,
        j = s * (d / 2 - 0.062)
      box(rails, w / 2 - 0.05, h / 2, j, 0.085, h, 0.084, ink, 0.012)
      box(rails, w / 2 - 0.099, h / 2, j, 0.025, h, 0.025, brass)
      box(floor, w / 2 - 0.116, 0.61, j, 0.045, 1.22, 0.047, ink)
    }
    box(floor, w / 2 - 0.116, 1.2, 0, 0.064, 0.05, d - 0.045, wood, 0.018)
    box(floor, w / 2 - 0.116, 0.6, 0, 0.021, 0.063, d - 0.11, ink)
    for (const y of [0, lift.max]) {
      box(rails, w / 2 - 0.06, y + 1.05, 0, 0.05, 0.22, 0.115, ink, 0.009)
      const disc = new T.Mesh(
        new T.CylinderGeometry(0.036, 0.036, 0.018, 24),
        new T.MeshStandardMaterial({ color: brass, emissive: '#ffb253', emissiveIntensity: 1.55 }),
      )
      disc.rotation.z = Math.PI / 2
      disc.position.set(w / 2 - 0.09, y + 1.062, 0)
      rails.add(disc)
      ticks.push(() => {
        disc.material.emissiveIntensity = lift.target === y ? 1.45 : 0.04
      })
    }
    ticks.push(() => {
      floor.position.y = q.top
    })
  }
  return ticks
}
