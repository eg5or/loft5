import * as T from 'three'
import { Batch, Library, seedFor, oak, walnut, ink, gold, ivory, tau } from './collection-mesh.js'
import { collectionStyle, landscape, printStudy, woven } from './collection-art.js'
import { inside } from './layout.js'
import { front } from './furniture.js'
import type { Furniture } from './types.js'

function paint(w: number, h: number, fn: (c: CanvasRenderingContext2D) => void) {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const c = canvas.getContext('2d')
  if (!c) return null
  fn(c)
  const tex = new T.CanvasTexture(canvas)
  tex.colorSpace = T.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function clothTexture(id: string, w: number, d: number, seed?: number) {
  const W = Math.round(w * 275),
    D = Math.round(d * 275)
  return paint(W, D, (c) => {
    const rand = seedFor(id, seed)
    const style = collectionStyle(seed)
    if (style) woven(c, W, D, style, id, seed!)
    else {
      c.fillStyle = '#ddc9a6'
      c.fillRect(0, 0, W, D)
      c.lineWidth = 1.7
      const frame = 15
      for (let i = 0; i < 6; i++) {
        c.strokeStyle = i === 1 ? '#947251' : '#b8a082'
        const a = frame + i * 4
        c.strokeRect(a, a, W - a * 2, D - a * 2)
      }
      c.save()
      c.beginPath()
      c.rect(41, 41, W - 82, D - 82)
      c.clip()
      c.translate(W / 2, D / 2)
      for (let i = -1; i <= 1; i++) {
        c.beginPath()
        c.strokeStyle = ['#a9784b', '#ac8c68', '#997857'][i + 1]
        c.lineWidth = i === 0 ? 32 : 4
        const radius = 202 + i * 31
        c.arc(-W * 0.405, D * 0.334, radius, Math.PI, Math.PI * 2.35)
        c.stroke()
      }
      c.fillStyle = '#cbb089'
      c.fillRect(W * 0.127, -D * 0.5, W * 0.36, D * 0.56)
      c.strokeStyle = '#e7d5ac'
      for (let i = 0; i < 6; i++) {
        c.beginPath()
        c.lineWidth = 2
        c.arc(W * 0.467, -D * 0.361, 129 + i * 10, Math.PI * 0.45, Math.PI * 1.35)
        c.stroke()
      }
      c.restore()
    }
    const im = c.getImageData(0, 0, W, D)
    for (let i = 0; i < W * D; i++) {
      const grain = (rand() - 0.5) * 53 + ((i % W) % 2 ? 11 : -9) + (((i / W) | 0) % 3 ? 7 : -9)
      for (let k = 0; k < 3; k++) im.data[4 * i + k] += grain
    }
    c.putImageData(im, 0, 0)
  })
}

export function rug(b: Batch) {
  const { o, lib } = b
  const room = lib.world.plan.rooms.find((r) => inside(o.at, r))!
  const turn = o.yaw === 90 || o.yaw === 270
  const width = Math.min(o.size[0] * 2.05, (turn ? room.size[1] : room.size[0]) * 0.83)
  const depth = Math.min(o.size[2] * 2.64, (turn ? room.size[0] : room.size[1]) * 0.86)
  const enough = inside(o.at, room, (turn ? depth : width) * 0.5 + 0.09, (turn ? width : depth) * 0.5 + 0.09)
  if (!enough) return
  // Stay just below the loose-prop contact pass. The rug consumes no ray hits.
  const face = new T.Mesh(
    new T.PlaneGeometry(width, depth),
    new T.MeshStandardMaterial({
      map: clothTexture(o.id, width, depth, lib.world.plan.seed),
      roughness: 0.98,
    }),
  )
  face.position.y = 0.00094
  face.rotation.x = -Math.PI * 0.5
  face.userData.surface = 'fabric'
  face.raycast = () => {}
  face.receiveShadow = true
  b.parent.add(face)
  for (const side of [-1, 1]) {
    const n = Math.floor(depth / 0.013)
    for (let i = 0; i < n; i++) {
      const j = i * 0.013 - depth * 0.5 + 0.005
      const x = width * 0.5 * side
      b.rod(
        'wool',
        i % 2 ? 0xa78a5c : 0xe9d2ac,
        [x, 0.001, j],
        [x + side * (0.018 + b.random() * 0.018), 0.001, j + 0.003 * b.random()],
        0.002,
        0.0016,
        3,
      )
    }
  }
}

// Wall accessories must stay attached to architecture if a sofa is moved.
export function wallOffset(lib: Library, o: Furniture) {
  const room = lib.world.plan.rooms.find((r) => inside(o.at, r))
  if (!room) return 0
  const [x, z] = front(o),
    axis = Math.abs(x) > 0.5 ? 0 : 1,
    cross = 1 - axis
  const dist =
    (axis === 0 ? x : z) < 0 ? room.at[axis] + room.size[axis] - o.at[axis] : o.at[axis] - room.at[axis]
  if (dist - o.size[2] / 2 > 0.31) return 0
  for (const w of lib.world.plan.windows ?? []) {
    if (w.room !== room.id) continue
    const side = axis === 0 ? (x > 0 ? 'west' : 'east') : z > 0 ? 'north' : 'south'
    if (
      w.side === side &&
      Math.abs(room.at[cross] + w.offset - o.at[cross]) < (w.width + o.size[0]) * 0.5 + 0.12
    )
      return 0
  }
  const edge = room.at[axis] + ((axis === 0 ? x : z) < 0 ? room.size[axis] : 0)
  for (const d of lib.world.plan.doors)
    if (
      d.between.includes(room.id) &&
      Math.abs(edge - d.at[axis]) < 0.001 &&
      Math.abs(d.at[cross] - o.at[cross]) < (d.width + o.size[0]) * 0.5 + 0.09
    )
      return 0
  return dist
}

export function wallPrint(b: Batch, offset: number) {
  const { o, w, h } = b
  const room = b.lib.world.plan.rooms.find((r) => inside(o.at, r))!
  const group = new T.Group()
  group.position.set(o.at[0], 0, o.at[1])
  group.rotation.y = (-(o.yaw ?? 0) * Math.PI) / 180
  group.userData.zone = room.id
  b.parent.parent!.add(group)
  const pw = Math.min(2.19, w * 0.747),
    ph = Math.min(b.lib.world.plan.height - h - 0.47, pw * 0.612)
  if (ph < 0.38) return
  const level = h + 0.27 + ph * 0.5,
    z = -offset + 0.062
  const frame = b.lib.batch(group, o)
  frame.box('walnut', 0x442d1f, 0, level, z, pw + 0.04, ph + 0.04, 0.035, 0.005)
  frame.box('brass', gold, 0, level, z + 0.018, pw + 0.012, ph + 0.012, 0.004)
  frame.build()
  const W = 944,
    H = Math.round((W * ph) / pw)
  const painting = paint(W, H, (c) => {
    const seed = b.lib.world.plan.seed
    const style = collectionStyle(seed)
    const rand = seedFor(o.id, seed)
    if (style === 2) landscape(c, W, H, o.id, seed!)
    else if (style === 1) printStudy(c, W, H, o.id, seed!)
    else {
      c.fillStyle = '#d9bf9f'
      c.fillRect(0, 0, W, H)
      c.save()
      c.scale(W, H)
      c.fillStyle = '#b57321'
      c.beginPath()
      c.moveTo(0.166, -0.05)
      c.lineTo(0.79, -0.025)
      c.bezierCurveTo(0.826, 0.125, 0.79, 0.267, 0.724, 0.421)
      c.bezierCurveTo(0.556, 0.513, 0.289, 0.563, 0.121, 0.579)
      c.quadraticCurveTo(0.117, 0.254, 0.166, -0.05)
      c.fill()
      c.fillStyle = '#913819'
      c.beginPath()
      c.moveTo(0.389, 1.05)
      c.bezierCurveTo(0.41, 0.72, 0.395, 0.522, 0.602, 0.454)
      c.quadraticCurveTo(0.818, 0.333, 1.044, 0.378)
      c.lineTo(1.02, 1.04)
      c.fill()
      c.fillStyle = '#80341a'
      c.fillRect(0, 0.698, 0.077, 0.397)
      c.fillStyle = '#312b20'
      c.fillRect(0.075, 0.698, 0.006, 0.317)
      c.restore()
    }
    for (let i = 0; i < 4700; i++) {
      const x = rand() * W,
        y = rand() * H
      c.fillStyle = i % 2 ? '#fff5b00d' : '#3e26120f'
      c.fillRect(x, y, rand() * 11, rand() * 29)
    }
    const img = c.getImageData(0, 0, W, H)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = (rand() - 0.5) * 38
      for (let j = 0; j < 3; j++) img.data[i + j] += v
    }
    c.putImageData(img, 0, 0)
  })
  const canvas = new T.Mesh(
    new T.PlaneGeometry(pw, ph),
    new T.MeshStandardMaterial({ map: painting, roughness: 0.81 }),
  )
  canvas.position.set(0, level, z + 0.022)
  canvas.userData.surface = 'plaster'
  canvas.receiveShadow = true
  group.add(canvas)
}

export function curtains(scene: T.Scene, lib: Library) {
  const { plan } = lib.world
  for (const win of plan.windows ?? []) {
    if (win.width < 1.6 || win.sill > 0.6) continue
    const base = scene.getObjectByName(win.id)
    if (!base) continue
    const width = Math.min(win.width * 0.173, 0.44)
    const c = plan.height - 0.08
    const shade = new T.MeshStandardMaterial({
      color: 0xf2e5cf,
      transparent: true,
      opacity: 0.76,
      side: T.DoubleSide,
      roughness: 0.98,
      depthWrite: false,
    })
    for (const s of [-1, 1]) {
      const g = new T.PlaneGeometry(1, 1, 44, 12)
      const { position: p, uv } = g.attributes
      for (let i = 0; i < p.count; i++) {
        const u = uv.getX(i),
          v = uv.getY(i)
        const phase = u * tau * 5.8 + 0.47 * Math.cos(v * 6.4 + u * 5) + 0.6 * u
        const fold = 0.038 * Math.sin(phase) + 0.006 * Math.sin(phase * 2 + v)
        const fall = (1 - v) ** 3
        const x = win.width * 0.5 - width * u * (1 + fall * 0.177) + 0.065 + 0.041 * Math.sin(v * 2.86)
        p.setXYZ(
          i,
          s * x,
          0.016 + 0.022 * Math.sin(u * 19) * fall + c * v - (win.height * 0.5 + win.sill),
          0.151 + fold + 0.021 * fall,
        )
      }
      g.computeVertexNormals()
      const curtain = new T.Mesh(g, shade)
      curtain.userData.pickThrough = true
      curtain.userData.drape = true
      base.add(curtain)
    }
  }
}
