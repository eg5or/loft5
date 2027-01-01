import * as T from 'three'
import { Batch, detail, gold, ink, ivory, seedFor, tau, type Library, type Vec } from './collection-mesh.js'
import { offset, propBox } from './furniture.js'
import { footprint, inside, overlap } from './layout.js'

export type Patch = { kind: string; x: number; z: number; width: number; depth: number; round?: boolean; fixture?: boolean }

// Contact footprints stay in the support's local frame, including after relocation.
export function fixture(b: Batch, kind: string, x: number, z: number, width: number, depth = width, round = true) {
  const patches: Patch[] = b.parent.userData.stillLife ??= []
  patches.push({ kind, x, z, width, depth, round, fixture: true })
}

export function posFree(b: Batch, x: number, z: number, rx: number, rz = rx, high = 0.02) {
  const { o, lib: { world } } = b
  if (Math.abs(x) + rx > b.w / 2 || Math.abs(z) + rz > b.d / 2) return false
  if (o.asset === 'table.pedestal' && Math.hypot(Math.abs(x) + rx, Math.abs(z) + rz) > b.w / 2) return false
  const top = b.h + (o.base ?? 0)
  if (top + high > world.plan.height) return false
  const [u, v] = offset(o, z, x)
  const turn = o.yaw === 90 || o.yaw === 270
  const box = { x: u, z: v, width: (turn ? rz : rx) * 2 + 0.026, depth: (turn ? rx : rz) * 2 + 0.026 }
  for (const p of world.props) {
    if (p.broken) continue
    const bounds = propBox(p)
    if (p.y + bounds.height / 2 > top && p.y - bounds.height / 2 < top + high && overlap(bounds, box))
      return false
  }
  return !world.plan.objects.some((item) => {
    const base = item.base ?? 0
    return item.id !== o.id && base < top + high && base + item.size[1] > top && overlap(footprint(item), box)
  })
}

// Infer the use of an otherwise generic cabinet from its neighbours.
// A wall between a desk and a dresser should keep their accessories separate.
function cabinetUse(b: Batch) {
  const { plan } = b.lib.world
  const room = plan.rooms.find((r) => inside(b.o.at, r))
  let nearest = 2.8, use = 'entry'
  for (const other of plan.objects) {
    if (!room || !inside(other.at, room)) continue
    const distance = Math.hypot(b.o.at[0] - other.at[0], b.o.at[1] - other.at[1])
    if (distance >= nearest) continue
    if (other.asset?.startsWith('kitchen.') || other.asset === 'appliance.coffee') use = 'kitchen'
    else if (other.asset === 'desk.writer') use = 'study'
    else if (other.asset === 'bed.platform') use = 'bedroom'
    else continue
    nearest = distance
  }
  return use
}

type Pose = [x: number, z: number, yaw?: number]
type Piece = Patch & { angle: number; draw: (batch: Batch) => void }

// Try the natural reach zone first. Reserve the real, rotated rectangle before
// the next piece is tried. Never move a loose object to make a vignette fit.
export function stillLife(b: Batch) {
  const { o, w, d, lib } = b
  if (lib.clutter < 0.26 || Math.min(w, d) < 0.24) return
  const rand = seedFor('surface/' + o.id, lib.world.plan.seed)
  const patches: Patch[] = b.parent.userData.stillLife ??= []
  // A fixture can overhang the foot that casts its contact shadow.
  const occupied = patches.map((p) => {
    switch (p.kind) {
      case 'reading': return { ...p, width: 0.22, depth: 0.22 }
      case 'monitor': return { ...p, width: 0.62, depth: 0.228 }
      case 'fruit': return { ...p, width: 0.31, depth: 0.31 }
      case 'board': return { ...p, width: 0.392, depth: 0.27 }
      default: return p
    }
  })
  const pieces: Piece[] = []
  function place(kind: string, min: number, size: Vec, draw: Piece['draw'], poses: Pose[], round = false) {
    if (lib.clutter < min) return
    const tilt = round ? 0 : (rand() - 0.5) * 0.075
    for (const [x, z, yaw = 0] of poses) {
      const angle = yaw + tilt
      const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle))
      const width = size[0] * c + size[2] * s
      const depth = size[2] * c + size[0] * s
      const patch = { kind, x, z, width, depth, round }
      const padded = { x, z, width: width + 0.028, depth: depth + 0.028 }
      if (!posFree(b, x, z, width / 2 + 0.012, depth / 2 + 0.012, size[1])) continue
      if (occupied.some((p) => overlap(p, padded))) continue
      occupied.push(patch)
      patches.push(patch)
      pieces.push({ ...patch, angle, draw })
      return
    }
  }

  switch (o.asset) {
    case 'table.travertine':
      place('magazine', 0.26, [0.174, 0.032, 0.248], magazine, [
        [-w * 0.29, d / 2 - 0.12, 1.48], [-w * 0.28, 0, -0.21],
        [-w * 0.132, -d * 0.15, 0.036], [w * 0.32, 0, 0.21],
      ])
      place('film', 0.51, [0.126, 0.052, 0.083], film, [
        [w * 0.374, -d * 0.204, -0.24], [-w * 0.372, -d * 0.36, 0.16],
      ])
      break
    case 'desk.writer':
      place('sketchbook', 0.26, [0.304, 0.03, 0.222], sketchbook, [
        [-w * 0.237, d * 0.153, -0.16], [w * 0.266, d * 0.163, 0.14],
        [-w * 0.318, 0, -0.043], [0, d * 0.228, 0.087],
      ])
      place('pencils', 0.37, [0.114, 0.2, 0.114], pencils, [
        [-w * 0.27, -d * 0.252], [w * 0.295, -d * 0.27], [-w * 0.41, 0],
      ], true)
      place('memo', 0.45, [0.099, 0.018, 0.098], memo, [
        [w * 0.223, -d * 0.253, 0.11], [-w * 0.37, d * 0.223, 0.31],
      ])
      place('keys', 0.53, [0.144, 0.018, 0.094], keys, [
        [w * 0.358, d * 0.181, 0.16], [-w * 0.41, -d * 0.213, -0.29],
      ])
      break
    case 'table.dinner':
      for (const side of [-1, 1]) {
        const z = d / 2 - 0.19
        place('setting', side < 0 ? 0.26 : 0.43, [0.396, 0.059, 0.286], setting, [
          [side * w * 0.254, -side * z, side > 0 ? Math.PI : 0],
          [-side * w * 0.254, -side * z, side > 0 ? Math.PI : 0],
          [side * w * 0.266, 0, side > 0 ? Math.PI / 2 : -Math.PI / 2],
        ])
      }
      break
    case 'cabinet.oak': {
      const use = w < 0.75 ? 'bedside' : cabinetUse(b)
      const back: Pose[] = [[w * 0.303, -d * 0.14, 0.056], [0, -d * 0.213, -0.12], [w * 0.282, d * 0.234, 0.12]]
      const front: Pose[] = [[w * 0.117, d * 0.195, 0.31], [w * 0.346, d * 0.22, -0.14], [-w * 0.21, d * 0.163, -0.13]]
      if (use === 'kitchen') {
        place('caddies', 0.27, [0.218, 0.132, 0.119], caddies, back)
        place('biscuits', 0.51, [0.129, 0.04, 0.129], biscuits, [[w * 0.092, d * 0.26], [w * 0.341, d * 0.26]], true)
      } else {
        if (use === 'bedroom') place('trinkets', 0.27, [0.218, 0.132, 0.119], bottles, back)
        else if (use === 'study') place('pencils', 0.27, [0.114, 0.2, 0.114], pencils, [[w * 0.293, -d * 0.153]], true)
        else place('clock', 0.27, [0.126, 0.157, 0.078], clock, [
          [w * 0.3, -d * 0.206, -0.24], [-w * 0.239, 0, 0.22],
        ])
        if (use === 'entry') place('keys', 0.49, [0.144, 0.018, 0.094], keys, front)
        else place('memo', 0.51, [0.099, 0.018, 0.098], memo, front)
      }
      break
    }
    case 'table.pedestal':
      place('biscuits', 0.37, [0.129, 0.04, 0.129], biscuits, [[0.134, 0], [-0.134, 0], [0, 0]], true)
      break
    case 'kitchen.island':
      place('cruets', 0.49, [0.218, 0.19, 0.119], bottles, [
        [w * 0.344, -d * 0.296, -0.13], [w * 0.22, -d * 0.31, 0.09],
      ])
      break
    case 'bath.vanity':
      if (w * 0.306 > 0.46) place('toiletries', 0.34, [0.218, 0.19, 0.119], bottles, [
        [-w * 0.306, -d * 0.114], [w * 0.306, -d * 0.114],
      ])
      break
  }
  if (!pieces.length) return
  const q = detail(b.parent, o, lib, 4.8)
  q.parent.name = 'loft5/still-life'
  for (const piece of pieces) stamp(q, piece)
  const mesh = q.build().get('ceramic')!
  mesh.raycast = () => {}
  mesh.castShadow = false
  if (pieces.some((p) => ['magazine', 'sketchbook', 'memo', 'film'].includes(p.kind))) {
    const printed = printStock(lib)
    if (printed) mesh.material = printed
  }
}

// Bake a piece's local frame once. All small forms, printed faces and colours
// share one indexed draw per support, without an extra node for each part.
function stamp(q: Batch, { x, z, angle, draw }: Piece) {
  const start = q.bins.get('ceramic')?.p.length ?? 0
  draw(q)
  const { p, n, uv } = q.bins.get('ceramic')!
  const c = Math.cos(angle), s = Math.sin(angle)
  for (let i = start; i < p.length; i += 3) {
    const a = p[i], b = p[i + 2], nx = n[i], nz = n[i + 2]
    p[i] = x + a * c + b * s
    p[i + 1] += q.h
    p[i + 2] = z + b * c - a * s
    n[i] = nx * c + nz * s
    n[i + 2] = nz * c - nx * s
    const j = (i / 3) * 2
    if (uv[j] >= 2) uv[j] -= 2
    else {
      uv[j] = 0.94
      uv[j + 1] = 0.1
    }
  }
}

// A single small atlas for the entire scene. The bottom-right white patch
// lets vertex-tinted frames, bindings and stationery use the very same draw.
const stock = new WeakMap<Library, T.MeshStandardMaterial>()
const sheets = {
  cover: [8, 8, 224, 320],
  spread: [248, 8, 256, 182],
  note: [248, 206, 104, 104],
  film: [368, 206, 116, 88],
} as const
function printStock(lib: Library) {
  if (typeof document === 'undefined') return
  const cached = stock.get(lib)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 352
  const context = canvas.getContext('2d')
  if (!context) return
  const c = context
  const rand = seedFor('paper', lib.world.plan.seed)
  c.fillStyle = '#fff'
  c.fillRect(0, 0, canvas.width, canvas.height)
  function rect(color: string, x: number, y: number, w: number, h: number) {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  function disk(color: string, x: number, y: number, radius: number) {
    c.fillStyle = color
    c.beginPath()
    c.arc(x, y, radius, 0, tau)
    c.fill()
  }
  c.save()
  c.translate(8, 8)
  const blue = rand() > 0.5 ? '#15566a' : '#1f4d47'
  const dark = '#152c37', red = '#d24d29', pale = '#fef1cf'
  rect(pale, 0, 0, 224, 320)
  c.fillStyle = dark
  c.font = 'bold 65px Georgia, serif'
  c.fillText('Folio', 10, 56)
  c.font = 'bold 10px sans-serif'
  c.fillText('N° ' + (10 + Math.floor(89 * rand())), 178, 21)
  c.fillText('SPACE    /    DESIGN    /    OBJECTS', 12, 72)
  rect(blue, 10, 82, 204, 207)
  disk('#ffba47', 163, 129, 34)
  // Two offset arcades and the long cast shadow of the front stair.
  for (const [x, y, color, inner] of [[11, 155, '#f4a564', '#943e27'], [95, 209, red, dark]] as const) {
    disk(color, x + 53, y, 53)
    rect(color, x, y, 106, 289 - y)
    disk(inner, x + 53, y, 30)
    rect(inner, x + 23, y, 60, 289 - y)
    for (let i = 0; i < 7; i++) {
      rect(pale, x + 33 - i * 5, 245 + i * 6, 48, 6)
      rect('#c77345', x + 33 - i * 5, 247 + i * 6, 48, 4)
    }
  }
  c.fillStyle = dark
  c.font = 'italic 15px Georgia, serif'
  c.fillText('A study of light', 12, 308)
  for (let i = 155; i < 212; i += 3) rect(dark, i, 296, 0.7 + rand() * 1.6, 16)
  for (let i = 0; i < 5200; i++) rect('#33231b1a', rand() * 224, rand() * 320, 1, 1)
  // Project the folded frames onto the paper. These soft contact marks and
  // a cool tint under each lens cost no transparency or extra shadow pass.
  for (const sign of [-1, 1]) {
    const x = 112 + sign * 44, y = 225 - sign * 11.6
    c.strokeStyle = '#4824144a'
    c.lineWidth = 9
    c.beginPath()
    c.ellipse(x + 2, y + 3, 33, 29, 0, 0, tau)
    c.stroke()
    const tint = c.createLinearGradient(x - 24, y - 28, x + 24, y + 28)
    tint.addColorStop(0, '#d6f1ff97')
    tint.addColorStop(0.35, '#a4dbef43')
    tint.addColorStop(1, '#1c3e592f')
    c.fillStyle = tint
    c.fill()
  }
  c.restore()

  function handwriting(x: number, y: number, rows: number) {
    c.strokeStyle = '#354962'
    c.lineWidth = 0.86
    for (let j = 0; j < rows; j++) {
      const row = y + j * 10
      const end = x + 58 + 28 * rand()
      c.beginPath()
      for (let u = x; u < end; u += 3) {
        if (u === x || rand() < 0.16) c.moveTo(u, row)
        else c.quadraticCurveTo(u + 1, row - 9 * rand(), u + 2, row + rand())
      }
      c.stroke()
    }
  }
  c.save()
  c.translate(248, 8)
  rect('#f9efdd', 0, 0, 256, 182)
  for (let i = 24; i < 180; i += 10) rect('#a1b9be', 0, i, 256, 0.55)
  rect('#c37760', 14, 0, 0.7, 182)
  handwriting(20, 33, 6)
  handwriting(20, 113, 4)
  c.strokeStyle = '#3e4655'
  c.lineWidth = 1.3
  for (let i = 0; i < 3; i++) {
    c.beginPath()
    const x = 138 + 21 * i
    c.moveTo(x, 107)
    c.lineTo(x, 61 - 4 * i)
    c.lineTo(x + 27, 29 - 4 * i)
    c.lineTo(x + 56, 55 - 4 * i)
    c.lineTo(x + 56, 107)
    c.closePath()
    c.stroke()
    rect('#b86143', x + 5, 77 - 4 * i, 13, 30 + 4 * i)
  }
  handwriting(149, 133, 4)
  c.beginPath()
  c.moveTo(171, 164)
  c.lineTo(236, 43)
  c.lineWidth = 8
  c.strokeStyle = '#5c321838'
  c.stroke()
  c.restore()
  rect('#ffdb76', ...sheets.note)
  rect('#eeb957', 248, 206, 104, 15)
  handwriting(260, 242, 4)
  rect('#eba92a', ...sheets.film)
  rect('#b83120', 368, 270, 116, 24)
  c.fillStyle = '#33271d'
  c.font = 'bold 46px sans-serif'
  c.fillText('400', 380, 256)
  c.fillStyle = '#fff6db'
  c.font = 'bold 13px sans-serif'
  c.fillText('35 mm   •   36', 378, 287)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  const material = new T.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.58 })
  stock.set(lib, material)
  return material
}

// The UV offset marks only printed vertices until stamp() has collapsed
// the ordinary primitive UVs to the white portion of this atlas.
function sheet(q: Batch, kind: keyof typeof sheets, w: number, d: number, y: number, center = 0) {
  const geo = new T.PlaneGeometry(w, d, kind === 'film' ? 1 : 24, 1).rotateX(-Math.PI / 2)
  const { position: p, uv } = geo.attributes
  const [x, z, width, depth] = sheets[kind]
  const shades = []
  for (let i = 0; i < p.count; i++) {
    const u = uv.getX(i)
    const v = uv.getY(i)
    const valley = kind === 'spread' ? Math.exp(-Math.abs(u - 0.5) * 33) : 0
    const fold = kind === 'cover' ? Math.exp(-u * 20) : 0
    p.setY(i, 0.0025 * (fold - valley) + (kind === 'note' ? 0.003 * u ** 7 * (1 - v) : 0))
    const shade = 1 - 0.43 * valley - 0.22 * fold
    shades.push(shade, shade, shade)
    uv.setXY(i, 2 + (x + 1 + u * (width - 2)) / 512, 1 - (z + 1 + (1 - v) * (depth - 2)) / 352)
  }
  geo.setAttribute('color', new T.Float32BufferAttribute(shades, 3))
  geo.computeVertexNormals()
  q.add(finish, 0xffffff, geo, center, y, 0)
}

const finish = 'ceramic'
function magazine(q: Batch) {
  const indigo = 0x254655, trim = 0xb24b2c
  q.box(finish, indigo, 0, 0.001, 0, 0.174, 0.002, 0.248)
  for (let i = 0; i < 3; i++)
    q.box(finish, i % 2 ? 0xd4bb92 : ivory, 0, 0.003 + i * 0.002, 0, 0.17 + i * 0.001, 0.002, 0.245)
  q.box(finish, trim, -0.0845, 0.005, 0, 0.005, 0.01, 0.247, 0.002)
  sheet(q, 'cover', 0.173, 0.247, 0.00855)
  // Folded tortoiseshell frames: the temples are tucked underneath the rims.
  const brown = 0x472319, ebony = 0x1e1b18
  for (const side of [-1, 1]) {
    const x = side * 0.034, z = 0.05 - side * 0.009
    q.add(finish, brown, new T.TorusGeometry(0.026, 0.0026, 5, 20).scale(1, 0.87, 1), x, 0.019, z, -Math.PI / 2)
    q.box(finish, gold, side * 0.061, 0.017, z, 0.008, 0.007, 0.004)
    q.rod(finish, ebony, [side * 0.062, 0.016, z], [-side * 0.04, 0.011, z + side * 0.004], 0.002, 0.002, 6)
    q.rod(finish, brown, [-side * 0.04, 0.011, z + side * 0.004], [-side * 0.059, 0.011, z + side * 0.014], 0.0023)
  }
  q.rod(finish, gold, [-0.011, 0.019, 0.054], [0.011, 0.019, 0.046], 0.0021)
}

function film(q: Batch) {
  q.box(finish, 0xe9a332, 0.028, 0.018, 0, 0.052, 0.036, 0.04)
  q.box(finish, 0xb92f22, 0.028, 0.028, 0, 0.0526, 0.009, 0.0406)
  sheet(q, 'film', 0.052, 0.04, 0.0364, 0.028)
  for (const side of [-1, 1]) {
    const x = -0.031 + 0.012 * side, z = -side * 0.014
    q.cylinder(finish, ink, x, 0.021, z, 0.014, 0.042, 0.014, 12)
    q.cylinder(finish, side > 0 ? 0xf0af32 : ivory, x, 0.021, z, 0.0145, 0.035, 0.0145, 12)
    q.cylinder(finish, side > 0 ? 0xb93122 : 0x1d6855, x, 0.03, z, 0.0148, 0.007, 0.0148, 12)
    q.cylinder(finish, ink, x, 0.045, z, 0.006, 0.006, 0.006, 10)
    q.box(finish, ink, x + side * 0.014, 0.022, z, 0.007, 0.039, 0.004)
  }
}

function pencil(q: Batch, a: Vec, b: Vec, color: number) {
  function at(t: number): Vec {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  }
  q.rod(finish, color, a, at(0.9), 0.0039, 0.0039, 6)
  q.rod(finish, 0xeec591, at(0.9), at(0.981), 0.0039, 0.0011, 6)
  q.rod(finish, ink, at(0.981), b, 0.0011, 0.0002, 6)
  q.rod(finish, gold, at(0.026), at(0.051), 0.0042, 0.0042, 6)
}

function sketchbook(q: Batch) {
  q.box(finish, 0x37534f, 0, 0.002, 0, 0.304, 0.004, 0.218, 0.0015)
  for (const side of [-1, 1])
    q.box(finish, ivory, side * 0.075, 0.007, 0, 0.145, 0.006, 0.209)
  q.box(finish, 0xad4928, 0, 0.006, 0, 0.014, 0.004, 0.222)
  sheet(q, 'spread', 0.296, 0.21, 0.0105)
  pencil(q, [0.049, 0.0146, 0.082], [0.123, 0.0146, -0.057], 0xc37925)
}

function pencils(q: Batch) {
  q.lathe(finish, 0x23474a, 0, 0, 0, 0.041, 0.097,
    [[0.86, 0], [1, 0.08], [0.96, 1], [0.86, 1], [0.81, 0.39], [0, 0.39]], 16)
  q.add(finish, gold, new T.CylinderGeometry(0.04, 0.04, 0.003, 16, 1, true), 0, 0.087, 0)
  const colors = [0xbc422b, 0xd69537, 0xe1b885, ink, 0x44607b, 0x7d9457, 0xe7d2ab]
  colors.forEach((color, i) => {
    const a = i * tau / colors.length, x = Math.cos(a), z = Math.sin(a)
    const lean = 0.03 + q.random() * 0.02
    pencil(q, [x * 0.014, 0.041, z * 0.014], [x * lean, 0.143 + q.random() * 0.054, z * lean], color)
  })
}

function memo(q: Batch) {
  q.box(finish, 0xeca55a, 0, 0.003, 0, 0.089, 0.006, 0.086, 0, 0, -0.09)
  q.box(finish, 0xffdc77, 0, 0.009, 0, 0.086, 0.006, 0.085)
  sheet(q, 'note', 0.087, 0.086, 0.0126)
}

function keys(q: Batch) {
  q.add(finish, 0xc1bba7, new T.TorusGeometry(0.018, 0.0019, 5, 16), -0.012, 0.003, 0, -Math.PI / 2)
  q.box(finish, 0x743c25, -0.046, 0.003, 0, 0.043, 0.006, 0.032, 0.003)
  q.cylinder(finish, gold, -0.031, 0.006, 0, 0.004, 0.002, 0.004, 8)
  for (const side of [-1, 1]) {
    const tone = side < 0 ? 0xb9b5ad : gold
    const z = side * 0.014
    q.add(finish, tone, new T.TorusGeometry(0.009, 0.003, 5, 12), 0.007, 0.004, z, -Math.PI / 2)
    q.box(finish, tone, 0.035, 0.002, z, 0.045, 0.004, 0.007)
    for (let i = 0; i < 4; i++)
      q.box(finish, tone, 0.042 + i * 0.005, 0.002, z + side * 0.005, 0.003, 0.004, i % 2 ? 0.006 : 0.008)
  }
}

function caddies(q: Batch) {
  q.box(finish, 0x7d4827, 0, 0.006, 0, 0.218, 0.012, 0.119, 0.004)
  for (const side of [-1, 1]) {
    const x = side * 0.052, h = side > 0 ? 0.064 : 0.098
    q.cylinder(finish, side > 0 ? 0x954820 : 0x304346, x, 0.012 + h / 2, 0, 0.042, h, 0.042, 16)
    q.cylinder(finish, 0xcb975c, x, 0.015 + h, 0, 0.043, 0.009, 0.041, 16)
    q.cylinder(finish, 0x5b361c, x, 0.023 + h, 0, 0.009, 0.009, 0.012, 10)
    q.box(finish, ivory, x, 0.012 + h / 2, 0.042, 0.036, 0.022, 0.002)
    for (const dy of [-0.003, 0.003])
      q.box(finish, 0x542a20, x, 0.012 + h / 2 + dy, 0.0432, 0.021 + dy, 0.002, 0.001)
  }
}

function bottles(q: Batch) {
  const oil = q.o.asset === 'kitchen.island'
  const soap = q.o.asset === 'bath.vanity'
  const base = oil ? 0xa57946 : 0xbe9660
  q.box(finish, base, 0, 0.005, 0, 0.218, 0.01, 0.119, 0.004)
  q.box(finish, 0x5b3826, 0, 0.01, 0, 0.206, 0.002, 0.106)
  const tint = q.random() > 0.5 ? 0x954820 : 0x265052
  for (const side of [-1, 1]) {
    const x = side * 0.047, z = side * 0.01
    const h = (oil || soap ? 0.147 : 0.103) - (side > 0 ? 0.033 : 0)
    const tone = side > 0 ? ivory : oil ? 0x425021 : tint
    q.lathe(finish, tone, x, 0.011, z, 0.036, h,
      [[0.88, 0], [1, 0.03], [1, 0.69], [0.92, 0.76], [0.36, 0.84], [0.34, 1]], 14)
    q.cylinder(finish, side > 0 ? tint : ivory, x, 0.011 + h * 0.4, z, 0.0364, h * 0.31, 0.0364, 14)
    q.cylinder(finish, gold, x, 0.011 + h * 0.48, z, 0.0367, 0.003, 0.0367, 14)
    q.cylinder(finish, oil ? 0xac7646 : gold, x, h + 0.015, z, oil ? 0.014 : 0.019, 0.012, 0.017, 12)
    if (soap) {
      q.cylinder(finish, ink, x, h + 0.026, z, 0.006, 0.014, 0.006, 8)
      q.box(finish, ink, x - 0.012, h + 0.033, z, 0.045, 0.006, 0.009)
    }
  }
}

function setting(q: Batch) {
  const trim = q.random() > 0.5 ? 0x315153 : 0xb3532e
  q.lathe(finish, ivory, 0, 0, 0, 0.131, 0.026,
    [[0.6, 0], [1, 0.87], [0.99, 1], [0.66, 0.27], [0, 0.27]], 28)
  q.add(finish, trim, new T.TorusGeometry(0.126, 0.0022, 4, 28), 0, 0.024, 0, -Math.PI / 2)
  q.box(finish, trim, 0, 0.014, 0, 0.078, 0.013, 0.151, 0.005)
  q.box(finish, trim, -0.009, 0.025, 0, 0.06, 0.011, 0.151, 0.004)
  for (const x of [-0.029, -0.024]) q.box(finish, ivory, x, 0.031, 0, 0.002, 0.001, 0.142)
  q.box(finish, gold, 0, 0.032, 0, 0.079, 0.004, 0.023, 0.001)
  for (const side of [-1, 1]) {
    const x = 0.166 * side
    q.box(finish, 0x493024, x, 0.004, 0.04, 0.015, 0.008, 0.107, 0.003)
    q.box(finish, gold, x, 0.004, -0.035, 0.007, 0.004, 0.045)
    if (side > 0) q.box(finish, gold, x - 0.005, 0.003, -0.064, 0.018, 0.004, 0.103)
    else {
      q.box(finish, gold, x, 0.004, -0.061, 0.022, 0.004, 0.015)
      for (let i = 0; i < 4; i++)
        q.box(finish, gold, x + (i - 1.5) * 0.006, 0.005, -0.087, 0.003, 0.003, 0.039)
    }
  }
}

function biscuits(q: Batch) {
  q.lathe(finish, ivory, 0, 0, 0, 0.064, 0.015,
    [[0.54, 0], [1, 0.8], [0.98, 1], [0.59, 0.22], [0, 0.22]], 18)
  for (let i = 0; i < 2; i++) {
    const x = (i - 0.5) * 0.023, y = 0.009 + i * 0.011
    q.cylinder(finish, 0xce8040, x, y, 0, 0.032, 0.011, 0.031, 14)
    for (let k = 0; k < 8; k++) {
      const t = k * 2.4, r = 0.024 * Math.sqrt(q.random())
      q.cylinder(finish, 0x532c17, x + r * Math.cos(t), y + 0.0059, r * Math.sin(t), 0.0028, 0.002, 0.002, 5)
    }
  }
}

function clock(q: Batch) {
  const y = 0.077
  for (const side of [-1, 1])
    q.rod(finish, gold, [side * 0.036, 0.003, 0], [side * 0.022, 0.034, 0], 0.006)
  function face(color: number, r: number, z: number, depth: number) {
    q.add(finish, color, new T.CylinderGeometry(r, r, depth, 24), 0, y, z, Math.PI / 2)
  }
  face(0x23514b, 0.061, 0, 0.043)
  face(gold, 0.058, 0.023, 0.005)
  face(ivory, 0.054, 0.026, 0.002)
  for (let i = 0; i < 12; i++) {
    const a = tau * i / 12
    q.box(finish, ink, 0.046 * Math.sin(a), y + 0.046 * Math.cos(a), 0.028, 0.003, 0.008, 0.001, 0, 0, 0, -a)
  }
  q.rod(finish, ink, [0, y, 0.03], [0.033, y + 0.018, 0.03], 0.0016)
  q.rod(finish, ink, [0, y, 0.031], [-0.021, y + 0.014, 0.031], 0.002)
  q.cylinder(finish, gold, 0, y + 0.064, 0, 0.01, 0.009, 0.01, 10)
}
