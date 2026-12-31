import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Bind-space panels based on the workshop's sweater, tailoring and hand
// relief. One deterministic, mipmapped atlas for the entire body. It is
// used for colour and microrelief, with no canvas or texture fetch.
function fabric() {
  const size = 512,
    data = new Uint8ClampedArray(size * size * 4)
  let seed = 1551
  const wave = Array.from({ length: 512 }, (_, i) => Math.sin((i * Math.PI) / 64))
  for (let y = 0, k = 0; y < size; ++y) {
    for (let x = 0; x < size; ++x) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      const grain = seed / 0x80000000
      const seam = Math.abs(256 - x)
      let shade = 0,
        flush = 0
      if (y < 320) {
        const jacket = y < 192
        const stitch = (x + (y & 3)) % 5
        shade = 201 + 28 * grain + (stitch === 0 ? 34 : -7)
        if (!jacket && y >= 281 && y < 297) {
          shade += 44 * wave[(x * 16) & 127] - 25
          if (y === 284 || y === 286) shade += 59
        }
        // Alternating metal teeth, placket shadow and lockstitch.
        const edge = jacket ? seam : Math.abs(seam - 128)
        if (edge < 3) shade *= 0.6
        if (jacket && edge <= 1) shade = (x + y) % 3 ? 249 : 57
        if ((edge === 4 || edge === 6) && y % 4) shade = 255
        if (jacket && y > 45 && y < 169 && Math.abs(seam - 79 + (y - 43) / 5) < 1.4) shade *= 0.61
      } else if (y < 400) {
        shade = 188 + 37 * grain + ((x + 2 * y) % 5 === 0 ? 51 : 0)
        if (Math.abs(seam - 128) < 4) shade *= 0.62
      } else if (y < 480) {
        const v = y - 400
        const across = (x % 256) - 128
        // Veins, extensor tendons, knuckle creases and a warmer palm.
        const vein = Math.abs(across - 29 * wave[v] - 7 * wave[(v * 3) & 127])
        const line = Math.abs(v - 61 - 1.8 * wave[(x * 3) & 127])
        shade = 238 + 10 * grain + 5 * wave[(x + 7 * y) & 127]
        if (vein < 3 && v < 57) shade -= 14 - 4 * vein
        if (line < 1 || Math.abs(line - 3) < 0.6) shade -= 27
        flush = 14 * Math.max(0, (v - 42) / 38)
      } else shade = 214 + 35 * grain
      data[k++] = shade
      data[k++] = shade - flush
      data[k++] = shade - flush * 0.9
      data[k++] = 255
    }
  }
  const map = new T.DataTexture(new Uint8Array(data.buffer), size, size)
  map.generateMipmaps = true
  map.minFilter = T.LinearMipmapLinearFilter
  map.magFilter = T.LinearFilter
  map.anisotropy = 2
  map.needsUpdate = true
  return map
}

// Cross-sections in millimetres measured down the joint's local -Y axis.
// Bake bias folds once, gathering them near the elbow and hem.
type Section = [drop: number, xRadius: number, zRadius: number, tint?: number, offsetZ?: number]
type Panel = 'jacket' | 'sleeve' | 'cuff' | 'denim' | 'shoe' | 'palm'
function profile(panel: Panel, rows: Section[], count = 16, power = 1) {
  const pos: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    uv: number[] = []
  const tint = new T.Color(),
    zip = panel === 'jacket'
  const shape = (v: number) => Math.sign(v) * Math.pow(Math.abs(v), power)
  const cuts: Section[] = []
  const cloth = zip || panel === 'sleeve' || panel === 'cuff' || panel === 'denim'
  const separation = zip ? 22 : panel === 'denim' ? 43 : 14
  rows.forEach((row, i) => {
    if (i && cloth) {
      const prior = rows[i - 1]
      const steps = Math.ceil((row[0] - prior[0]) / separation)
      for (let j = 1; j < steps; ++j) {
        const mix = (n: number) => T.MathUtils.lerp(prior[n] ?? 0, row[n] ?? 0, j / steps)
        cuts.push([mix(0), mix(1), mix(2), prior[3], mix(4)])
      }
    }
    cuts.push(row)
  })
  cuts.forEach(([height, w, d, color = 0xffffff, z = 0], i) => {
    const t = (height - rows[0][0]) / (rows[rows.length - 1][0] - rows[0][0])
    let v =
      panel === 'denim'
        ? 323 + 73 * t
        : panel === 'shoe'
          ? 483 + 25 * t
          : panel === 'palm'
            ? 403 + 72 * t
            : zip
              ? 3 + t * 184
              : 195 + 84 * t
    if (panel === 'cuff') v = height < 238 ? 195 + 0.35 * (height + 50) : 404 + (height - 238) * 0.5
    for (let j = 0; j <= count; ++j) {
      const k = j - count / 2,
        seam = Math.abs(k)
      const angle = Math.PI + (zip && seam <= 3 ? k * 0.031 : (k * 2 * Math.PI) / count)
      let bulge = 0
      if (cloth && (panel !== 'cuff' || height < 196)) {
        const joint = panel === 'sleeve' ? 308 : 0
        const gather = Math.exp(-(((height - joint) / 104) ** 2))
        const size = zip ? 5.3 * T.MathUtils.smoothstep(seam, 2, 6) : 1.35 + gather * 2.45
        const bias =
          (zip ? 0.048 : 0.107) * height + 3.2 * Math.sin(angle * 2 + t) + 0.8 * Math.cos(angle * 4)
        bulge = size * (Math.sin(bias) + 0.27 * Math.sin(bias * 1.6))
        if (zip && seam === 2) bulge += 3
      }
      pos.push(
        ((w + bulge) * shape(Math.sin(angle))) / 1000,
        -height / 1000,
        (z + (d + bulge) * shape(Math.cos(angle))) / 1000,
      )
      uv.push(angle / (2 * Math.PI), v / 512)
      tint.setHex(zip && seam <= 1 ? (k ? 0x182b31 : 0xb5ab91) : color)
      tint.multiplyScalar(1 + Math.min(0, bulge * 0.058))
      colors.push(tint.r, tint.g, tint.b)
      if (!i || j === count) continue
      const a = (i - 1) * (count + 1) + j,
        b = a + count + 1
      indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(pos, 3))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  // Keep the texture seam, close the lighting seam.
  const n = geometry.attributes.normal,
    p = new T.Vector3(),
    q = new T.Vector3()
  for (let i = 0; i < n.count; i += count + 1) {
    p.fromBufferAttribute(n, i)
      .add(q.fromBufferAttribute(n, i + count))
      .normalize()
    n.setXYZ(i, p.x, p.y, p.z)
    n.setXYZ(i + count, p.x, p.y, p.z)
  }
  return geometry
}

// Like the workshop trainers, keep the cords and sewn panels in the
// shoe's own batch. The last, tongue and laces always pivot together.
function trainer(upper: T.BufferGeometry) {
  const parts: T.BufferGeometry[] = [upper]
  for (let row = 0; row < 5; ++row) {
    const z = -0.084 - 0.014 * row
    const y = [0.026, 0.014, 0.008, 0.003, -0.001][row]
    for (const sign of [-1, 1]) {
      const curve = new T.CatmullRomCurve3([
        new T.Vector3(sign * 0.032, y - 0.014, z + 0.007),
        new T.Vector3(0, y + 0.003 * sign, z),
        new T.Vector3(-sign * 0.032, y - 0.019, z - 0.007),
      ])
      const lace = new T.TubeGeometry(curve, 4, 0.0027, 4)
      const color = new T.Color(0xe9d9b5)
      const rgb = new Float32Array(lace.attributes.position.count * 3)
      for (let j = 0; j < rgb.length; j += 3) {
        color.toArray(rgb, j)
        lace.attributes.uv.setXY(j / 3, 0.1, 0.98)
      }
      lace.setAttribute('color', new T.BufferAttribute(rgb, 3))
      parts.push(lace)
    }
  }
  return mergeGeometries(parts)
}

const jacket = 0x496f72,
  rib = 0x29434b,
  fold = 0x2a464a,
  jeans = 0x41546e,
  hem = 0x202c3a
const suede = 0x8b5136,
  leather = 0x633824,
  sole = 0xe9dbc2
const skin = 0xd99d7f,
  knuckle = 0xcc8b6a
export const lengths = { thigh: 0.44, shin: 0.435, sleeve: 0.32, forearm: 0.275, ankle: 0.082 }

export function wardrobe() {
  const map = fabric()
  const mat = new T.MeshStandardMaterial({
    vertexColors: true,
    map,
    bumpMap: map,
    bumpScale: 0.0012,
    roughness: 0.82,
  })
  const patterns = {
    jacket: profile(
      'jacket',
      [
        [-79, 0, 0, rib],
        [-55, 96, 78, rib],
        [-29, 171, 102, jacket],
        [36, 206, 126, jacket],
        [126, 194, 129, jacket],
        [222, 172, 119, jacket],
        [330, 165, 115, jacket],
        [376, 173, 123, jacket],
        [400, 170, 116, fold],
        [408, 172, 120, jacket],
        [427, 162, 116, rib],
        [460, 162, 116, rib],
        [462, 0, 0, rib],
      ],
      36,
    ),
    hips: profile('denim', [
      [-96, 0, 0, hem],
      [-80, 150, 103, hem],
      [-27, 174, 114, jeans],
      [20, 178, 116, jeans],
      [79, 134, 87, hem],
      [94, 0, 0, hem],
    ]),
    sleeve: profile('sleeve', [
      [-62, 0, 0, jacket],
      [-48, 47, 49, jacket],
      [-16, 67, 69, jacket],
      [73, 73, 71, jacket],
      [180, 62, 63, jacket],
      [259, 58, 60, jacket],
      [273, 53, 56, fold],
      [283, 60, 59, jacket],
      [315, 57, 57, jacket],
      [351, 41, 43, jacket],
      [372, 0, 0, jacket],
    ]),
    forearm: profile('cuff', [
      [-50, 0, 0, fold],
      [-31, 43, 41, jacket],
      [13, 56, 57, jacket],
      [38, 55, 56, fold],
      [62, 60, 58, jacket],
      [119, 53, 55, jacket],
      [171, 47, 44, jacket],
      [183, 49, 48, fold],
      [191, 48, 49, jacket],
      [204, 42, 44, rib],
      [214, 42, 43, rib],
      [215, 42, 43, 0x92755b],
      [217, 42, 43, 0x92755b],
      [218, 42, 43, rib],
      [236, 39, 38, rib],
      [238, 37, 37, 0x152326],
      [238, 32, 29, knuckle],
      [269, 30, 25, skin],
      [285, 23, 23, skin],
      [294, 0, 0, skin],
    ]),
    thigh: profile('denim', [
      [-71, 0, 0, hem],
      [-28, 89, 92, hem],
      [75, 91, 94, jeans],
      [190, 83, 87, jeans],
      [323, 68, 75, jeans],
      [391, 64, 69, jeans],
      [408, 67, 69, jeans],
      [442, 64, 68, jeans],
      [484, 44, 49, jeans],
      [503, 0, 0, jeans],
    ]),
    shin: profile('denim', [
      [-54, 0, 0, jeans],
      [-38, 47, 46, jeans],
      [17, 63, 66, jeans],
      [56, 61, 58, hem],
      [68, 63, 61, jeans],
      [156, 66, 72, jeans, 7],
      [332, 54, 55, jeans],
      [372, 56, 59, jeans],
      [376, 58, 60, 0x445165],
      [401, 57, 59, 0x445165],
      [404, 51, 53, hem],
      [443, 44, 46, hem],
      [455, 0, 0, hem],
    ]),
    shoe: trainer(
      profile(
        'shoe',
        [
          [-48, 0, 0, hem],
          [-42, 52, 65, leather],
          [-30, 55, 71, suede],
          [-9, 56, 87, suede, -14],
          [6, 57, 107, leather, -37],
          [12, 57, 125, suede, -52],
          [23, 58, 131, suede, -56],
          [46, 60, 133, suede, -56],
          [51, 60, 133, leather, -56],
          [52, 61, 134, sole, -56],
          [71, 61, 134, sole, -56],
          [75, 61, 134, 0x4b3932, -56],
          [82, 59, 129, hem, -56],
          [82, 0, 0, hem, -56],
        ],
        24,
        0.74,
      ),
    ),
    palm: profile(
      'palm',
      [
        [-22, 0, 0, skin],
        [-9, 21, 27, skin],
        [10, 23, 32, skin],
        [30, 24, 38, skin],
        [53, 19, 40, skin],
        [73, 14, 40, skin],
        [82, 11, 37, knuckle],
        [88, 0, 0, skin],
      ],
      20,
      0.82,
    ).rotateX(Math.PI / 2),
  }
  function part(parent: T.Object3D, kind: keyof typeof patterns, suffix = '') {
    const mesh = new T.Mesh(patterns[kind], mat)
    mesh.name = kind + suffix
    parent.add(mesh)
    return mesh
  }
  return { part }
}
