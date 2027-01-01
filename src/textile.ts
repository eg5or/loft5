import * as T from 'three'
import type { Batch, Library } from './collection-mesh.js'

// One half-MiB atlas per furnished scene. The left half contains four
// pillow fronts, the right half is a folded wool throw. Six pixels of seam
// allowance keep neighbouring cloth out of the filtered edges.
const fabrics = new WeakMap<Library, T.DataTexture>()

function yarn(i: number) {
  const x = Math.abs((i % 64) - 32)
  if (x < 2) return 0xc07746
  if (x < 11 || x === 14) return 0x353c3b
  if (x < 17 || x === 28) return 0xefdcb8
  if (x < 20) return 0x765844
  return 0xb69b77
}

function cover(panel: number, x: number, y: number) {
  const a = Math.abs(x - 64),
    b = Math.abs(y - 64)
  const border = Math.max(a, b)
  // Two quiet backgrounds and a contrasting pair of foreground cushions.
  if (panel === 0) return a === 42 || a === 46 ? 0x9b6b46 : 0xe6cc9a
  if (panel === 1) return border === 51 ? 0x9b8960 : 0x36554f
  if (panel === 2) {
    // Stepped lozenges woven in three interlocking colours.
    const d = 3 * Math.floor(a / 3) + b
    if (border > 47) return border === 50 ? 0x673c2a : 0xb65a35
    if (d < 7 || (d > 22 && d < 28) || d > 79) return 0xe8c08a
    if (d < 16 || (d > 31 && d < 34)) return 0x4c4233
    if (d > 43 && d < 50) return 0xcc8545
    return 0xa54222
  }
  const band = Math.abs((a % 30) - 15)
  if (band < 4 || band === 8) return 0x34494a
  return band === 11 ? 0xbb6639 : 0xecd9b1
}

function weave() {
  const rgba = new Uint8ClampedArray(512 * 256 * 4)
  const yarns = Array.from({ length: 512 }, (_, i) => yarn(i))
  // Uneven dye uptake belongs to a strand, rather than a single pixel.
  const slub = Array.from({ length: 512 }, (_, i) =>
    0.038 * Math.sin(i * 19.713) + 0.027 * Math.sin(i * 0.63) + 0.019 * Math.cos(i * 0.246))
  let seed = 1219,
    index = 0
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 512; x++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      const twill = (x + (y & 8 ? y : -y)) & 3
      const strand = twill < 2 ? slub[y] : slub[x]
      const fibre = 0.965 + strand + 0.093 * (seed / 0x80000000) + (twill === 0 ? 0.109 : -0.035)
      const weft = x < 256 ? cover((x >> 7) + 2 * (y >> 7), x & 127, y & 127) : yarns[2 * y]
      const warp = x < 256 ? weft : yarns[x]
      const f = twill < 2 ? 0.71 : 0.29
      for (let shift = 16; shift >= 0; shift -= 8) {
        rgba[index++] = fibre * (f * ((weft >> shift) & 255) + (1 - f) * ((warp >> shift) & 255))
      }
      rgba[index++] = 255
    }
  }
  const map = new T.DataTexture(new Uint8Array(rgba.buffer), 512, 256)
  map.name = 'loft5/upholstery'
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = true
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.anisotropy = 2
  map.needsUpdate = true
  return map
}

// Isolate the pattern from the library's plain velvet and wool. Both
// accent draws use the same texture, disposed once by release(scene).
export function finishCovers(batch: Batch) {
  const meshes = [...batch.build().values()]
  for (const mesh of meshes) {
    let map = fabrics.get(batch.lib)
    if (!map) {
      map = weave()
      fabrics.set(batch.lib, map)
    }
    mesh.material = mesh.material.clone()
    mesh.material.map = map
  }
  return meshes
}

export function printCover(geo: T.BufferGeometry, panel: number, cord: boolean) {
  const uv = geo.attributes.uv
  // The cut panels carry normalised UVs. Keep the cord on the border dye.
  const x = (panel & 1) * 128 + 6
  const y = ((panel >> 1) & 1) * 128 + 6
  for (let i = 0; i < uv.count; i++) {
    const s = cord ? 0 : uv.getX(i)
    const t = cord ? 0 : uv.getY(i)
    uv.setXY(i, (x + 116 * s) / 512, (y + 116 * t) / 256)
  }
}
