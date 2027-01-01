import * as T from 'three'
import { Batch, Library, seedFor, gold, tau } from './collection-mesh.js'
import { collectionStyle, landscape, printStudy, woven } from './collection-art.js'
import { heirloom, lake, contactPrints } from './decor-print.js'
import { inside, wall } from './layout.js'
import { front, offset, propBox } from './furniture.js'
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
  const density = Math.min(275, 1024 / Math.max(w, d))
  const W = Math.max(1, Math.round(w * density)),
    D = Math.max(1, Math.round(d * density))
  return paint(W, D, (c) => {
    const rand = seedFor(id, seed)
    const style = collectionStyle(seed)
    if (style) woven(c, W, D, style, id, seed!)
    else heirloom(c, W, D, id, seed)
    const im = c.getImageData(0, 0, W, D)
    for (let i = 0; i < W * D; i++) {
      const grain = (rand() - 0.5) * 53 + ((i % W) % 2 ? 11 : -9) + (((i / W) | 0) % 3 ? 7 : -9)
      for (let k = 0; k < 3; k++) im.data[4 * i + k] += grain
    }
    c.putImageData(im, 0, 0)
  })
}

// Scope the reusable paper atlas to the scene that will dispose its material.
const proofMaterials = new WeakMap<Library, T.MeshStandardMaterial>()
function proofs(b: Batch) {
  if (b.lib.clutter < 0.48 || b.w < 1.1 || b.d < 0.64) return
  const { o } = b
  const x = 0.165,
    z = 0.165
  const [u, v] = offset(o, z, x)
  const turn = o.yaw === 90 || o.yaw === 270
  const overlap = b.lib.world.props.some((p) => {
    const box = propBox(p)
    return (
      Math.abs(p.y - box.height / 2 - b.h - (o.base ?? 0)) < 0.02 &&
      Math.abs(u - p.x) < box.width / 2 + (turn ? 0.12 : 0.16) &&
      Math.abs(v - p.z) < box.depth / 2 + (turn ? 0.16 : 0.12)
    )
  })
  if (overlap) return
  let material = proofMaterials.get(b.lib)
  if (!material) {
    const map = paint(360, 264, (c) => contactPrints(c, b.lib.world.plan.seed))
    if (!map) return
    material = new T.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.68 })
    proofMaterials.set(b.lib, material)
  }
  const prints = new T.Mesh(new T.PlaneGeometry(0.3, 0.22), material)
  prints.rotation.x = -Math.PI / 2
  prints.position.set(x, b.h + 0.00055, z)
  prints.userData.surface = 'paper'
  prints.userData.pickThrough = true
  prints.raycast = () => {}
  prints.receiveShadow = true
  b.parent.add(prints)
}

export function rug(b: Batch) {
  proofs(b)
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
  const { height, seed } = b.lib.world.plan
  const style = collectionStyle(seed)
  const top = h + (o.base ?? 0)
  const pw = Math.min(2.19, w * 0.747),
    ph = Math.min(height - top - 0.47, pw * 0.612)
  if (ph < 0.38) return
  const group = new T.Group()
  group.position.set(o.at[0], 0, o.at[1])
  group.rotation.y = (-(o.yaw ?? 0) * Math.PI) / 180
  group.userData.zone = room.id
  group.userData.wallPrint = true
  b.parent.parent!.add(group)
  const frame = b.lib.batch(group, o)
  const surface = -offset + wall
  const slats = style === 0 && !room.outline && w >= 1.8 && offset - b.d / 2 > wall + 0.04
  if (slats) {
    // All battens share the frame's walnut batch. Leave the plinth clear.
    const left = -0.49 * w,
      width = Math.min(w * 0.39, 1.32)
    const length = height - 0.12,
      y = 0.104 + length / 2
    const n = Math.round(width / 0.049),
      pitch = width / n
    frame.box('walnut', 0x271c19, left + width / 2, y, surface + 0.003, width, length, 0.006)
    const tones = [0x6f4129, 0x7f4e34, 0x75452a, 0x855536, 0x69412a]
    for (let i = 0; i < n; i++) {
      const col = tones[Math.floor(frame.random() * tones.length)]
      frame.box('walnut', col, left + (i + 0.5) * pitch, y, surface + 0.016, pitch * 0.715, length, 0.02)
    }
    frame.box('brass', gold, left + width + 0.004, y, surface + 0.013, 0.008, length, 0.026)
  }
  const level = top + 0.27 + ph * 0.5,
    z = surface + (slats ? 0.04 : 0.014)
  if (slats) {
    // Match the depth of the battens with spacer blocks on the plaster side.
    for (const sign of [-1, 1])
      frame.box('walnut', 0x361f15, pw * 0.42, level + sign * ph * 0.35, surface + 0.013, 0.08, 0.05, 0.026)
  }
  frame.box('walnut', 0x442d1f, 0, level, z, pw + 0.056, ph + 0.056, 0.028)
  frame.box('brass', gold, 0, level, z + 0.0155, pw + 0.02, ph + 0.02, 0.003)
  for (const sign of [-1, 1]) {
    frame.box('walnut', 0x523321, sign * (pw / 2 + 0.019), level, z + 0.025, 0.018, ph + 0.056, 0.022, 0.002)
    frame.box(
      'walnut',
      0x523321,
      0,
      level + sign * (ph / 2 + 0.019),
      z + 0.025,
      pw + 0.02,
      0.018,
      0.022,
      0.002,
    )
  }
  const wood = frame.build().get('walnut')!
  if (slats) {
    wood.material = wood.material.clone()
    wood.material.userData.grainHeight = height
  }
  const W = 944,
    H = Math.round((W * ph) / pw)
  const painting = paint(W, H, (c) => {
    const rand = seedFor(o.id, seed)
    const border = Math.min(W * 0.05, H * 0.09)
    c.fillStyle = '#ede0c7'
    c.fillRect(0, 0, W, H)
    c.strokeStyle = '#b09a72'
    c.lineWidth = 1.6
    c.strokeRect(border - 6, border - 6, W - 2 * border + 12, H - 2 * border + 12)
    c.save()
    c.translate(border, border)
    c.scale(1 - (2 * border) / W, 1 - (2 * border) / H)
    c.beginPath()
    c.rect(0, 0, W, H)
    c.clip()
    if (style === 2) landscape(c, W, H, o.id, seed!)
    else if (style === 1) printStudy(c, W, H, o.id, seed!)
    else lake(c, W, H, seed)
    c.restore()
    const shade = c.createLinearGradient(0, 0, 0, 18)
    shade.addColorStop(0, '#321d1388')
    shade.addColorStop(1, '#321d1300')
    c.fillStyle = shade
    c.fillRect(0, 0, W, 18)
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
  canvas.position.set(0, level, z + 0.018)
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
      vertexColors: true,
      transparent: true,
      // Each panel is one open sheet, without a solid interior to sort.
      forceSinglePass: true,
      opacity: 0.76,
      side: T.DoubleSide,
      roughness: 0.98,
      depthWrite: false,
    })
    for (const s of [-1, 1]) {
      const g = new T.PlaneGeometry(1, 1, 44, 12)
      const { position: p, uv } = g.attributes
      const tint = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
      for (let i = 0; i < p.count; i++) {
        const u = uv.getX(i),
          v = uv.getY(i)
        const phase = u * tau * 5.8 + 0.47 * Math.cos(v * 6.4 + u * 5) + 0.6 * u
        const fold = 0.038 * Math.sin(phase) + 0.006 * Math.sin(phase * 2 + v)
        const fall = (1 - v) ** 3
        const x = win.width * 0.5 - width * u * (1 + fall * 0.177) + 0.065 + 0.041 * Math.sin(v * 2.86)
        // The pleat valleys receive less light. The weighted hem stays off the floor.
        const hem = 0.021 + 0.014 * Math.sin(u * 19 + s * 0.7)
        const light = (0.887 + fold * 2.7) * (v === 0 || v === 1 ? 0.82 : 1)
        tint.setXYZ(i, light, light, light)
        p.setXYZ(
          i,
          s * x,
          0.016 + (hem - 0.016) * fall + c * v - (win.height * 0.5 + win.sill),
          0.151 + fold + 0.021 * fall,
        )
      }
      g.setAttribute('color', tint)
      g.computeVertexNormals()
      const curtain = new T.Mesh(g, shade)
      curtain.userData.pickThrough = true
      curtain.userData.drape = true
      base.add(curtain)
    }
  }
}
