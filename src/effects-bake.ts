import * as T from 'three'
import { footprint } from './layout.js'
import type { Furniture, Room } from './types.js'

export interface Aperture {
  center: T.Vector3
  normal: T.Vector3
  width: number
  height: number
}

/** Positions, dimensions and normals come from the actual pane, including its parent transform. */
export function measurePane(mesh: T.Mesh): Aperture {
  const box = mesh.geometry.boundingBox
  if (!box) mesh.geometry.computeBoundingBox()
  const bounds = mesh.geometry.boundingBox!
  const size = bounds.getSize(new T.Vector3()).multiply(mesh.getWorldScale(new T.Vector3()))
  return {
    center: mesh.localToWorld(bounds.getCenter(new T.Vector3())),
    normal: new T.Vector3(0, 0, 1).transformDirection(mesh.matrixWorld),
    width: Math.abs(size.x),
    height: Math.abs(size.y),
  }
}

const byte = (value: number) => Math.round(255 * T.MathUtils.clamp(value, 0, 1))

/** One irradiance/visibility atlas per occupied zone. Each channel has an independent
 * drive so moving the sun or switching a bulb never rebakes the static channels.
 * R = contact visibility, G = diffuse sky, B = switched bounce, A = wall openness. */
export function bakeZone(room: Room, items: Furniture[], panes: Aperture[], density: number) {
  const [x0, z0] = room.at
  const [width, depth] = room.size
  const resolution = (metres: number) => T.MathUtils.clamp(Math.ceil(metres * density), 16, density * 8)
  const w = resolution(width),
    h = resolution(depth)
  const dx = width / w,
    dz = depth / h
  const data = new Uint8Array(w * h * 4)
  const texture = new T.DataTexture(data, w, h)
  texture.magFilter = texture.minFilter = T.LinearFilter
  texture.name = 'loft5/light/' + room.id
  texture.needsUpdate = true

  // The average sky contribution falls off with distance to the finite opening,
  // rather than the centre of a point light. Only windows owned by this room contribute.
  for (let j = 0; j < h; j++) {
    const z = (j + 0.5) * dz
    for (let i = 0; i < w; i++) {
      const x = (i + 0.5) * dx
      const edgeX = Math.min(x, width - x),
        edgeZ = Math.min(z, depth - z)
      const open = (1 - 0.33 * Math.exp(-edgeX * 5)) * (1 - 0.33 * Math.exp(-edgeZ * 5))
      let sky = 0
      for (const pane of panes) {
        const u = x + x0 - pane.center.x,
          v = z + z0 - pane.center.z
        const reach = u * pane.normal.x + v * pane.normal.z
        const lateral = Math.max(0, Math.abs(u * pane.normal.z - v * pane.normal.x) - pane.width / 2)
        const area = pane.width * pane.height
        sky += area / (area + 0.6 + 0.64 * reach * reach + 1.65 * lateral * lateral)
      }
      const k = (j * w + i) * 4
      data[k] = byte(1 - 0.44 * Math.exp(-Math.max(0, Math.min(edgeX, edgeZ) - 0.04) * 18))
      data[k + 1] = byte(open * (0.18 + 0.78 * sky))
      data[k + 3] = byte(open)
    }
  }

  // Rasterize bounded footprints locally. This scales with the occupied area and
  // avoids a furniture loop in every fragment or even every texel in a large room.
  function stamp(x: number, z: number, a: number, b: number, blur: number, weight: number, lamp = false) {
    const rx = a + blur * 2.4,
      rz = b + blur * 2.4
    const startX = Math.max(0, Math.floor((x - rx - x0) / dx))
    const startZ = Math.max(0, Math.floor((z - rz - z0) / dz))
    const endX = Math.min(w, Math.ceil((x + rx - x0) / dx))
    const endZ = Math.min(h, Math.ceil((z + rz - z0) / dz))
    for (let j = startZ; j < endZ; j++) {
      const v = Math.max(0, Math.abs(z0 + (j + 0.5) * dz - z) - b)
      for (let i = startX; i < endX; i++) {
        const u = Math.max(0, Math.abs(x0 + (i + 0.5) * dx - x) - a)
        const k = (j * w + i) * 4
        const value = weight * Math.exp(-(u * u + v * v) / (blur * blur))
        if (lamp) data[k + 2] += Math.round((255 - data[k + 2]) * value)
        else data[k] = Math.round(data[k] * (1 - value))
      }
    }
  }
  for (const item of items) {
    // This atlas represents the ground floor. Furniture upstairs must not
    // darken the room below it through the mezzanine.
    if ((item.base ?? 0) > 0.3) continue
    const { x, z, width: w, depth: d } = footprint(item)
    const spread = Math.min(0.35, 0.14 + 0.16 * item.size[1])
    stamp(x, z, w * 0.36, d * 0.36, spread, item.type === 'lamp' ? 0.18 : 0.36)
    if (item.type === 'table') {
      const turn = item.yaw === 90 || item.yaw === 270
      const leg = Math.min(0.032, w * 0.07, d * 0.07)
      for (const a of [-1, 1])
        for (const b of [-1, 1])
          stamp(x + a * w * (turn ? 0.4 : 0.43), z + b * d * (turn ? 0.43 : 0.4), leg, leg, 0.072, 0.83)
    } else {
      const base = item.type === 'lamp' ? 0.32 : item.type === 'sofa' ? 0.45 : 0.5
      stamp(x, z, w * base, d * base, 0.085, 0.77)
    }
  }
  const sources = items.filter((item) => item.type === 'lamp')
  const last = new Map<string, boolean>()
  function relight(switches: ReadonlyMap<string, boolean>) {
    if (!sources.some(({ id }) => last.get(id) !== !!switches.get(id))) return
    for (let k = 2; k < data.length; k += 4) data[k] = 0
    for (const {
      id,
      at: [x, z],
      size,
    } of sources) {
      const lit = !!switches.get(id)
      last.set(id, lit)
      if (lit) stamp(x, z, 0, 0, Math.min(3.2, 1.3 + 0.6 * size[1]), 0.86, true)
    }
    texture.needsUpdate = true
  }
  return { texture, relight }
}

export const finishes = {
  // Tile pitch in metres, mean roughness, metalness, slope strength.
  stone: [.72,.53,0,.074],
  marble: [1.45,.24,0,.031],
  brick: [.52,.83,0,.20],
  glass: [.32,.08,.08,.006],
  glaze: [.23,.33,.01,.036],
  leather: [.085,.46,0,.17],
  boucle: [.24,.90,0,.34],
  paper: [.09,.87,0,.095],
  leaf: [.14,.53,0,.10],
  floor: [3.6, 0.39, 0, 0.095],
  tile: [0.6, 0.27, 0, 0.085],
  concrete: [1.2, 0.76, 0, 0.19],
  wood: [0.92, 0.48, 0, 0.13],
  plaster: [0.55, 0.89, 0, 0.12],
  brass: [0.26, 0.32, 0.83, 0.08],
  fabric: [0.18, 0.87, 0, 0.27],
} as const
export type Finish = keyof typeof finishes

// A shared, immutable age field removes repeated transcendental operations on first
// entry. Keep only the two runtime tile sizes, never arbitrary authoring resolutions.
const ageFields = new Map<number, Float64Array>()
function ageField(n: number) {
  if (n !== 128 && n !== 192) return
  const cached = ageFields.get(n)
  if (cached) return cached
  const data = new Float64Array(n * n)
  for (let j = 0; j < n; j++) {
    const v = Math.PI * 2 * (j / n)
    for (let i = 0; i < n; i++) {
      const u = Math.PI * 2 * (i / n)
      data[j * n + i] = Math.sin(3 * u + 2 * v) * Math.cos(5 * v - Math.sin(2 * u))
    }
  }
  ageFields.set(n, data)
  return data
}

/** A tile encodes linear albedo variation, roughness and a two-channel slope.
 * A periodic height field keeps the relief continuous even at the wrap seam. */
export function finishMap(kind: Finish, n: number) {
  const data = new Uint8Array(n * n * 4)
  const ages = ageField(n)
  const heights = new Float32Array(n * n)
  let seed = 7293
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const grain = Array.from({ length: n }, random)
  const tau = Math.PI * 2
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const x = i / n,
        y = j / n,
        u = tau * x,
        v = tau * y
      const dust = random() - 0.5
      const age = ages ? ages[k] : Math.sin(3 * u + 2 * v) * Math.cos(5 * v - Math.sin(2 * u))
      let albedo = 0.93,
        rough = finishes[kind][1] as number,
        height = dust * 0.33
      if (kind === 'wood' || kind === 'floor') {
        // Interleave bands and open pores in the existing tile. Integer
        // angular periods wrap across both seams, including the end grain.
        const warp = 1.85 * Math.sin(u + 3 * v) + .71 * Math.cos(2 * u - 5 * v) + age * .44
        const ring = 12 * v + warp + 1.17 * Math.cos(v * 3 - Math.sin(u))
        const band = .5 + .5 * Math.sin(ring)
        const latewood = band * band * band * band
        const vein = Math.sin(41 * v + 1.85 * warp + 1.46 * latewood)
        const fibre = grain[Math.floor(j + warp + n) % n] - .5
        const pores = Math.max(0, .49 * vein - dust - .57)
        height += fibre * .21 + vein * .11 - pores * .36
        albedo += .043 + .069 * vein + .145 * fibre + .096 * dust - .163 * latewood - .22 * pores
        rough += fibre * .08 - vein * .031 + age * .047 + pores * .32
        if (kind === 'floor') {
          // 1.8 × 0.2 m staggered planks with recessed joints.
          const row = Math.floor(y * 18),
            board = 2 * x + (row % 3) / 3
          const joint = Math.min(
            Math.abs(18 * y - Math.round(18 * y)) * 0.2,
            Math.abs(board - Math.round(board)) * 1.8,
          )
          const recess = Math.max(0, 1 - (joint * n) / 3.6)
          const tint = grain[2 * row + (Math.floor(board) % 2)] - 0.5
          albedo += tint * 0.36 - 0.32 * recess
          height -= recess * 0.85
          rough += recess * 0.19 + tint * .09
        }
      } else if (kind === 'tile') {
        const grout = Math.max(0, 1 - Math.min(x, y, 1 - x, 1 - y) / 0.008)
        albedo -= 0.3 * grout + 0.04 * age
        height = height * 0.16 - 0.86 * grout
        rough += 0.4 * grout
      } else if (kind === 'concrete') {
        const pit = Math.max(0, 0.045 - random()) * 14
        height -= pit
        albedo += 0.16 * dust + 0.07 * age - 0.48 * pit
      } else if(kind==='stone'||kind==='marble'){
        const vein=2*u+3*v+2*Math.sin(u+v)+.53*Math.cos(3*u-4*v)+.19*age
        const stripe=Math.pow(Math.max(0,Math.cos(vein)),28)
        const pocket=kind==='stone'?Math.max(0,.06-random())*8:0
        height=height*.19-.05*stripe-pocket
        albedo+=.035*age-.13*stripe-.44*pocket+.035*dust
        rough+=pocket+.08*stripe
      } else if(kind==='brick'){
        const row=Math.floor(8*y), bed=2*x+.5*(row%2)
        const joint=Math.min(Math.abs(8*y-Math.round(8*y)),Math.abs(bed-Math.round(bed))*4)
        const mortar=1-T.MathUtils.smoothstep(joint,.045,.115)
        albedo+=.13*grain[row*3+Math.floor(bed)]-.15*age+.19*mortar+.17*dust
        height+=.2*age-mortar*.85
      } else if(kind==='glass'||kind==='glaze'){
        const fleck=kind==='glaze'?Math.max(0,.014-random())*16:0
        height=height*.1+.025*age-fleck
        albedo+=.04*dust-fleck
        rough+=.04*age+fleck
      } else if(kind==='boucle'||kind==='leather'){
        const loops=Math.sin(26*u+age*7+Math.sin(7*v))*Math.cos(24*v+Math.sin(8*u))
        const relief=kind==='boucle'?loops*.49+random()*.35:-Math.pow(Math.abs(loops),2)*.34
        height+=relief
        albedo+=.26*relief+.13*dust
        rough+=.11*relief
      } else if(kind==='leaf'){
        const rib=Math.pow(.5+.5*Math.cos(21*v+5*Math.sin(u)),9)
        height=.09*dust+rib*.3
        albedo+=.135*rib+.14*age
      } else if(kind==='paper'){
        height*=.28
        albedo+=.11*dust+.035*grain[j]
      } else if (kind === 'fabric') {
        const thread = Math.sin(38 * u) * Math.sin(38 * v)
        albedo += thread * 0.1 + dust * 0.2
        height += thread * 0.45
      } else if (kind === 'brass') {
        const scratch = grain[j] - 0.5
        height += 0.18 * scratch
        const tarnish = Math.max(0, age - 0.17)
        albedo += 0.18 * scratch - 0.31 * tarnish
        rough += 0.23 * tarnish + 0.24 * scratch
      } else if (kind === 'plaster') {
        const pits = Math.max(0, -dust - .43) * 2.5
        height -= pits
        albedo += .103 * dust - pits
        rough += .06 * dust
      } else albedo += 0.1 * dust
      data[k * 4] = byte((albedo + (kind === 'plaster' ? 0.006 : 0.026) * age) / 1.2)
      data[k * 4 + 1] = byte(rough + 0.056 * age + 0.06 * dust)
      heights[k] = height
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      data[k * 4 + 2] = byte(
        0.5 + (heights[j * n + ((i + n - 1) % n)] - heights[j * n + ((i + 1) % n)]) * 0.5,
      )
      data[k * 4 + 3] = byte(
        0.5 + (heights[((j + n - 1) % n) * n + i] - heights[((j + 1) % n) * n + i]) * 0.5,
      )
    }
  return detailTexture(kind, n, data)
}

export function detailTexture(kind: Finish, n: number, data: Uint8Array<ArrayBuffer>) {
  const texture = new T.DataTexture(data, n, n)
  texture.name = 'loft5/finish/' + kind
  texture.wrapS = texture.wrapT = T.RepeatWrapping
  texture.magFilter = T.LinearFilter
  texture.minFilter = T.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 2
  texture.needsUpdate = true
  return texture
}
