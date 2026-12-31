import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// One continuous tube per finger. Bend the intermediate sections into the
// plane bisecting the links so a joint never opens up on a tight curl.
// The plates and crease shadows stay in each digit's surface coordinates.
const sections = [
  // Joint number, axial offset in radii, width, colour.
  [0, -0.83, 0.21, 0xbd7960],
  [0, 0, 1.12, 0xd69576],
  [0, 1.13, 1.05, 0xe7a98b],
  [1, -0.81, 0.92, 0xe1a180],
  [1, -0.31, 0.95, 0xc07e66],
  [1, 0, 0.98, 0xd2977c],
  [1, 0.66, 0.89, 0xe7a98b],
  [2, -0.57, 0.82, 0xdf9978],
  [2, -0.21, 0.83, 0xc98e72],
  [2, 0, 0.85, 0xd49877],
  [2, 0.55, 0.84, 0xe6a285],
  [3, -0.79, 0.84, 0xeaa88c],
  [3, -0.14, 0.83, 0xefab8b],
  [3, 0.32, 0.74, 0xe3a284],
  [3, 0.61, 0.52, 0xdf9878],
  [3, 0.78, 0, 0xcb8967],
]
const around = 12
const ring = Array.from({ length: around }, (_, i) => {
  const a = (i * 2 * Math.PI) / around
  return { cos: Math.cos(a), sin: Math.sin(a) }
})

export function fingers(palm: T.Mesh, side: number) {
  const joints = Array.from({ length: 20 }, () => new T.Vector3())
  palm.userData.pads = joints.filter((_, i) => i % 4 === 3)
  const tubes = 5 * sections.length * around,
    count = tubes + 5 * 25
  const indices: number[] = [],
    rgb: number[] = [],
    uv: number[] = []
  const tint = new T.Color()
  for (let i = 0; i < tubes; ++i) {
    const j = i % around,
      row = Math.floor(i / around) % sections.length
    tint.setHex(sections[row][3])
    rgb.push(tint.r, tint.g, tint.b)
    uv.push((j + 0.5) / around, (401 + row * 4) / 512)
    if (!row) continue
    const other = j === around - 1 ? i - j : i + 1
    indices.push(i - around, other - around, i, i, other - around, other)
  }
  // Curved nail plates in the distal bone frame. The root and tips are
  // narrower than the bed, with a pale free edge and darker cuticle.
  for (let i = tubes; i < count; ++i) {
    const row = Math.floor((i - tubes) / 5) % 5
    tint.setHex([0xc18374, 0xf4c6b7, 0xeeb4a3, 0xefbba8, 0xffe6ce][row])
    rgb.push(tint.r, tint.g, tint.b)
    uv.push(0.53, 0.81)
    if (row && (i - tubes) % 5) indices.push(i - 6, i - 5, i - 1, i - 1, i - 5, i)
  }
  const skin = new T.BufferGeometry()
  skin.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3))
  skin.setAttribute('normal', new T.BufferAttribute(new Float32Array(count * 3), 3))
  skin.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  skin.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
  skin.setIndex(indices)
  // Two hands, two draws, including the nails. Keep the animated vertices
  // contiguous, and only upload them if the pose changed.
  const geometry = (palm.geometry = mergeGeometries([skin, palm.geometry]))
  geometry.boundingSphere = new T.Sphere(new T.Vector3(0, 0, -0.07), 0.125)
  const position = geometry.getAttribute('position') as T.BufferAttribute
  const normal = geometry.getAttribute('normal') as T.BufferAttribute
  position.setUsage(T.DynamicDrawUsage)
  normal.setUsage(T.DynamicDrawUsage)
  const axis = new T.Vector3(),
    dorsal = new T.Vector3(),
    lateral = new T.Vector3()
  const centre = new T.Vector3(),
    direction = new T.Vector3(),
    radial = new T.Vector3()
  const links = [new T.Vector3(), new T.Vector3(), new T.Vector3()]
  const previous = joints.map(() => new T.Vector3())
  return {
    joints,
    update() {
      if (!joints.some((joint, i) => joint.distanceToSquared(previous[i]) > 1e-11)) return
      for (let i = 0; i < joints.length; ++i) previous[i].copy(joints[i])
      let k = 0,
        nail = tubes
      for (let i = 0; i < 5; ++i) {
        const thumb = i === 4,
          radius = thumb ? 0.0132 : 0.0105 - i * 0.00057
        const base = i * 4
        for (let j = 0; j < 3; ++j) links[j].subVectors(joints[base + j + 1], joints[base + j]).normalize()
        for (const [j, axial, width] of sections) {
          const a = links[Math.max(0, j - 1)],
            b = links[Math.min(j, 2)]
          const mix = T.MathUtils.smoothstep(axial, -0.86, 0.86)
          axis.copy(a).lerp(b, mix).normalize()
          centre.copy(joints[base + j]).addScaledVector(axial < 0 ? a : b, radius * axial)
          centre.addScaledVector(direction.subVectors(b, a), mix * (1 - mix) * radius * 0.75)
          if (thumb) {
            if (j === 0 && axial <= 0) {
              centre.x += side * 0.009
              centre.y += 0.005
              centre.z -= 0.005
            }
            lateral.set(0, 0.29, 1).cross(axis).normalize().negate()
            dorsal.crossVectors(lateral, axis)
          } else {
            dorsal.set(0, side, 0).cross(axis).normalize().negate()
            lateral.crossVectors(axis, dorsal)
          }
          for (const { cos, sin } of ring) {
            radial.copy(dorsal).multiplyScalar(cos).addScaledVector(lateral, sin)
            const size = radius * width * (thumb && j === 0 ? 1.17 : 1)
            position.setXYZ(
              k,
              centre.x + radial.x * size,
              centre.y + radial.y * size,
              centre.z + radial.z * size,
            )
            if (j === 3 && axial > 0) radial.multiplyScalar(width).addScaledVector(axis, axial).normalize()
            normal.setXYZ(k++, radial.x, radial.y, radial.z)
          }
        }
        for (let row = 0; row < 5; ++row) {
          const along = [-1.04, -0.85, -0.32, 0.11, 0.33][row]
          const height = [0.86, 0.88, 0.89, 0.87, 0.8][row]
          for (let j = -2; j <= 2; ++j) {
            const across = j * (row === 0 || row === 4 ? 0.19 : 0.26)
            centre
              .copy(joints[base + 3])
              .addScaledVector(axis, radius * along)
              .addScaledVector(lateral, radius * across)
              .addScaledVector(dorsal, radius * (height - 0.52 * across * across))
            radial
              .copy(dorsal)
              .addScaledVector(lateral, 0.88 * across)
              .addScaledVector(axis, Math.max(0, along))
              .normalize()
            position.setXYZ(nail, centre.x, centre.y, centre.z)
            normal.setXYZ(nail++, radial.x, radial.y, radial.z)
          }
        }
      }
      for (const attr of [normal, position]) {
        attr.clearUpdateRanges()
        attr.addUpdateRange(0, count * 3)
        attr.needsUpdate = true
      }
    },
  }
}
