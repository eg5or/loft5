import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { finish } from './finishes.js'
import type { World } from './world.js'
import type { Furniture } from './types.js'

export type Vec = [number, number, number]
export type Step = (dt: number, camera: T.Camera) => void
export type Shade = number | string
export const tau = Math.PI * 2
export const walnut = 0x73432a,
  oak = 0xb58451,
  ink = 0x292321,
  gold = 0xcda362,
  ivory = 0xefe3cb,
  chalk = 0xd5c4aa
export const clamp = T.MathUtils.clamp
export function seedFor(id: string, seed = 131) {
  let s = seed
  for (const char of id) s = Math.imul(s ^ char.charCodeAt(0), 0x01000193)
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296
}

export class Library {
  readonly materials = new Map<string, T.MeshStandardMaterial>()
  readonly steps: Step[] = []
  readonly clutter: number
  constructor(readonly world: World) {
    this.clutter = clamp(world.plan.clutter ?? 0.55, 0, 1)
  }
  material(name: string, wear = 0) {
    const k = name + '/' + wear
    if (!this.materials.has(k)) {
      const leaf = name === 'leaf',
        soft = ['wool', 'boucle', 'velvet', 'linen'].includes(name)
      const m = finish(name, wear, '#ffffff')
      m.vertexColors = true
      if (leaf || soft) m.side = T.DoubleSide
      this.materials.set(k, m)
    }
    return this.materials.get(k)!
  }
  batch(parent: T.Object3D, o: Furniture) {
    return new Batch(this, parent, o)
  }
}

// One shared bevel stencil. Dimensions move the eight corner centres;
// the normal and the winding at each sample are independent of radius.
// UVs in this batch are projected in metres, so the six face boundaries
// need no duplicates. Keep the full set of triangles and hard edges.
function bevelStencil() {
  const box = new RoundedBoxGeometry(1, 1, 1, 1, 0.1)
  const { position, normal } = box.attributes
  const samples: number[] = []
  const index: number[] = []
  const seen = new Map<string, number>()
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      y = position.getY(i),
      z = position.getZ(i)
    const key = x + '/' + y + '/' + z
    if (!seen.has(key)) {
      seen.set(key, seen.size)
      samples.push(Math.sign(x), Math.sign(y), Math.sign(z), normal.getX(i), normal.getY(i), normal.getZ(i))
    }
    index.push(seen.get(key)!)
  }
  box.dispose()
  return { samples, index }
}
const bevel = bevelStencil()
function rounded(w: number, h: number, d: number, r: number) {
  const count = bevel.samples.length / 6
  const xyz = new Float32Array(count * 3),
    normal = new Float32Array(count * 3)
  const axes = [w * 0.5 - r, h * 0.5 - r, d * 0.5 - r]
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < 3; k++) {
      const n = bevel.samples[6 * i + k + 3]
      xyz[3 * i + k] = bevel.samples[6 * i + k] * axes[k] + n * r
      normal[3 * i + k] = n
    }
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(xyz, 3))
  geo.setAttribute('normal', new T.BufferAttribute(normal, 3))
  geo.setAttribute('uv', new T.BufferAttribute(new Float32Array(count * 2), 2))
  geo.setIndex(bevel.index)
  return geo
}

// Bake local positions, tints and UVs once per finish. A bookcase with hundreds
// of spines or a whole crown of leaves needs just one draw per finish.
type Buffers = { p: number[]; n: number[]; uv: number[]; c: number[]; idx: number[] }
export class Batch {
  readonly bins = new Map<string, Buffers>()
  readonly random: () => number
  readonly w: number
  readonly h: number
  readonly d: number
  constructor(
    readonly lib: Library,
    readonly parent: T.Object3D,
    readonly o: Furniture,
  ) {
    this.random = seedFor(o.id, lib.world.plan.seed)
    ;[this.w, this.h, this.d] = o.size
  }
  add(key: string, col: Shade, geo: T.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    if (!this.bins.has(key)) this.bins.set(key, { p: [], n: [], uv: [], c: [], idx: [] })
    const b = this.bins.get(key)!
    if (rx || ry || rz) geo.rotateX(rx).rotateY(ry).rotateZ(rz)
    const a = geo.attributes,
      pos = a.position,
      n = a.normal,
      uv = a.uv,
      color = a.color,
      count = pos.count
    const off = b.p.length / 3,
      c = new T.Color(col)
    const soft = /boucle|linen|leather|velvet/.test(key)
    for (let i = 0; i < count; i++) {
      b.p.push(pos.getX(i) + x, pos.getY(i) + y, pos.getZ(i) + z)
      b.n.push(n.getX(i), n.getY(i), n.getZ(i))
      b.uv.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0)
      if (color) b.c.push(c.r * color.getX(i), c.g * color.getY(i), c.b * color.getZ(i))
      else {
        // The underside of a rolled edge and the creases where upholstery
        // meets the deck occlude ambient light even with the lamps off.
        const up = n.getY(i),
          depth = pos.getZ(i) + z,
          high = pos.getY(i) + y
        const shadow =
          soft && this.o.type === 'sofa'
            ? 0.7 * clamp((depth / this.d + 0.35) * 1.8, 0, 1) * clamp((high / this.h - 0.418) * 6, 0, 1) +
              0.3
            : 1
        const space = key === 'paper' ? 0.63 + 0.37 * clamp((depth / this.d) * 2 + 0.34, 0, 1) : 1
        const ao = (up < 0 ? 1 + 0.31 * up : 1) * (0.33 + 0.67 * shadow) * space
        b.c.push(c.r * ao, c.g * ao, c.b * ao)
      }
    }
    if (geo.index) {
      for (let i = 0; i < geo.index.count; i++) b.idx.push(off + geo.index.getX(i))
    } else for (let i = 0; i < count; i++) b.idx.push(off + i)
    geo.dispose()
  }
  box(
    key: string,
    col: Shade,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    const geo = r ? rounded(w, h, d, Math.min(w * 0.46, h * 0.46, d * 0.46, r)) : new T.BoxGeometry(w, h, d)
    const { position: p, normal: n, uv } = geo.attributes
    for (let i = 0; i < p.count; i++) {
      const a = Math.abs(n.getX(i)),
        b = Math.abs(n.getY(i)),
        c = Math.abs(n.getZ(i))
      uv.setXY(i, a > Math.max(b, c) ? p.getZ(i) : p.getX(i), b > Math.max(a, c) ? p.getZ(i) : p.getY(i))
    }
    this.add(key, col, geo, x, y, z, rx, ry, rz)
  }
  sphere(key: string, col: Shade, x: number, y: number, z: number, rx: number, ry = rx, rz = rx, sides = 12) {
    this.add(key, col, new T.SphereGeometry(1, sides, Math.ceil(sides * 0.65)).scale(rx, ry, rz), x, y, z)
  }
  cylinder(
    key: string,
    col: Shade,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    top = r,
    sides = 20,
  ) {
    this.add(key, col, new T.CylinderGeometry(top, r, h, sides), x, y, z)
  }
  lathe(
    key: string,
    col: Shade,
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    profile: number[][],
    sides = 24,
  ) {
    const g = new T.LatheGeometry(
      profile.map(([u, v]) => new T.Vector2(r * u, v * h)),
      sides,
    )
    this.add(key, col, g, x, y, z)
  }
  rod(key: string, col: Shade, from: Vec, to: Vec, r: number, rEnd = r, n = 8) {
    const a = new T.Vector3(...from),
      b = new T.Vector3(...to),
      dir = b.clone().sub(a)
    const geo = new T.CylinderGeometry(rEnd, r, dir.length(), n)
    geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize()))
    const m = a.lerp(b, 0.5)
    this.add(key, col, geo, m.x, m.y, m.z)
  }
  pipe(key: string, col: Shade, r: number, points: Vec[], steps = 16) {
    const path = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)))
    this.add(key, col, new T.TubeGeometry(path, steps, r, 7))
  }
  build() {
    const out = new Map<string, T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>>()
    for (const [key, b] of this.bins) {
      const g = new T.BufferGeometry()
      for (const [name, data, size] of [
        ['position', b.p, 3],
        ['normal', b.n, 3],
        ['uv', b.uv, 2],
        ['color', b.c, 3],
      ] as const)
        g.setAttribute(name, new T.Float32BufferAttribute(data, size))
      g.setIndex(b.idx)
      g.computeBoundingBox()
      g.computeBoundingSphere()
      const m = new T.Mesh(g, this.lib.material(key, this.o.wear))
      m.receiveShadow = true
      m.castShadow = true
      // Only window planes have the reserved glass tag. Item glass still uses its own finish.
      m.userData.surface =
        m.material.userData.finish?.pattern === 'glass'
          ? 'plaster'
          : (m.material.userData.finish?.pattern ?? 'plaster')
      this.parent.add(m)
      out.set(key, m)
    }
    this.bins.clear()
    return out
  }
}

// Secondary detail is hidden only when the camera is far away. A hidden
// parent never detaches meshes from the scene's disposal traversal.
export function detail(parent: T.Object3D, o: Furniture, lib: Library, radius = 5.8) {
  const g = new T.Group()
  parent.add(g)
  const eye = new T.Vector3()
  lib.steps.push((_dt, camera) => {
    const at = o.at
    camera.getWorldPosition(eye)
    const dx = at[0] - eye.x,
      dz = at[1] - eye.z
    const limit = radius + (g.visible ? 0.25 : 0)
    g.visible = dx * dx + dz * dz < limit * limit
  })
  return lib.batch(g, o)
}
