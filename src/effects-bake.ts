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
  stone: [0.72, 0.53, 0, 0.074],
  marble: [1.45, 0.24, 0, 0.031],
  brick: [0.52, 0.83, 0, 0.2],
  glass: [0.32, 0.08, 0.08, 0.006],
  glaze: [0.23, 0.33, 0.01, 0.036],
  leather: [0.085, 0.46, 0, 0.17],
  boucle: [0.24, 0.9, 0, 0.34],
  paper: [0.09, 0.87, 0, 0.095],
  leaf: [0.14, 0.53, 0, 0.1],
  floor: [3.6, 0.39, 0, 0.095],
  tile: [0.6, 0.27, 0, 0.085],
  concrete: [1.2, 0.76, 0, 0.19],
  wood: [0.92, 0.48, 0, 0.13],
  plaster: [0.55, 0.89, 0, 0.12],
  brass: [0.26, 0.32, 0.83, 0.08],
  fabric: [0.18, 0.87, 0, 0.27],
} as const
export type Finish = keyof typeof finishes

// Smooth seeded lattices whose opposite edges meet. Interpolation is
// separable: do the vertical interpolation once per lattice column per row.
function field(n: number, columns: number, rows: number, seed: number) {
  const values = new Float32Array(columns * rows)
  const data = new Float32Array(n * n)
  const column = new Float32Array(columns + 1)
  const left = new Uint16Array(n)
  const fraction = new Float32Array(n)
  for (let i = 0; i < values.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    values[i] = seed / 2147483648 - 1
  }
  for (let i = 0; i < n; i++) {
    const x = (i * columns) / n
    left[i] = Math.floor(x)
    const f = x - left[i]
    fraction[i] = f * f * (3 - 2 * f)
  }
  for (let j = 0; j < n; j++) {
    const y = (j * rows) / n,
      v = Math.floor(y),
      f = y - v,
      t = f * f * (3 - 2 * f)
    const a = columns * v,
      b = columns * ((v + 1) % rows)
    for (let i = 0; i < columns; i++) column[i] = values[a + i] * (1 - t) + values[b + i] * t
    column[columns] = column[0]
    for (let x = 0; x < n; x++) {
      const i = left[x]
      data[j * n + x] = column[i] + fraction[x] * (column[i + 1] - column[i])
    }
  }
  return data
}

// Cache only two shared CPU noise fields. Floors use their own scale and
// temporary workspace. Neither authored maps nor project seeds are retained.
const agesBySize = new Map<number, Float32Array>()
function ageField(n: number) {
  const cached = agesBySize.get(n)
  if (cached) return cached
  const values = field(n, 5, 4, 721319)
  const medium = field(n, 13, 16, 134821),
    fine = field(n, 37, 29, 31827)
  for (let i = 0; i < values.length; i++) values[i] = 0.77 * values[i] + 0.37 * medium[i] + 0.16 * fine[i]
  if (n === 128 || n === 192) agesBySize.set(n, values)
  return values
}

// One packed, mipmapped material mask per renderer. The four channels
// carry broad colour change, grain, polishing and isolated fine abrasions.
// The physical period differs from every base finish in the catalogue.
export function patinaMap() {
  const n = 256
  const bytes = new Uint8Array(n * n * 4)
  const broad = ageField(n),
    streak = field(n, 6, 79, 817331),
    wear = field(n, 9, 13, 83421),
    pores = field(n, 68, 67, 39421)
  for (let i = 0; i < broad.length; i++) {
    bytes[4 * i] = byte(0.5 + 0.51 * broad[i] + 0.12 * pores[i])
    bytes[4 * i + 1] = byte(0.5 + 0.36 * streak[i] + 0.17 * pores[i])
    bytes[4 * i + 2] = byte(0.5 + 0.41 * wear[i] + 0.16 * pores[i])
  }
  let seed = 414527
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let group = 0; group < 66; group++) {
    const x = n * random(),
      y = n * random(),
      angle = (random() - 0.5) * Math.PI
    for (let mark = 0; mark < 3; mark++) {
      const phase = angle + (random() - 0.5) * 0.24
      const dx = Math.cos(phase),
        dy = Math.sin(phase),
        len = 2 + Math.floor(random() ** 3 * 23)
      for (let j = 0; j < len; j++) {
        const a = Math.round(x + dx * j + dy * mark * 1.9) & 255
        const b = Math.round(y + dy * j - dx * mark * 1.9) & 255
        bytes[(a + b * n) * 4 + 3] = byte((0.47 + 0.53 * random()) * Math.sin((Math.PI * (j + 0.5)) / len))
      }
    }
  }
  const texture = detailTexture('wood', n, bytes)
  texture.name = 'loft5/patina'
  texture.anisotropy = 1
  return texture
}

// Wrap the sites once in a padded grid. Each texel can then visit
// a flat three-by-three neighbourhood without nine modulus operations.
function leatherSites(cells: number, random: () => number) {
  const n = cells + 4
  const offsets = Float32Array.from({ length: cells * cells * 2 }, random)
  const sites = new Float32Array(n * n * 2)
  for (let y = -2; y < cells + 2; y++)
    for (let x = -2; x < cells + 2; x++) {
      const i = 2 * ((y + 2) * n + x + 2),
        j = 2 * (((y + cells) % cells) * cells + ((x + cells) % cells))
      sites[i] = x + 0.1 + offsets[j] * 0.8
      sites[i + 1] = y + 0.1 + offsets[j + 1] * 0.8
    }
  return sites
}

/** A tile encodes linear albedo variation, roughness and a two-channel slope.
 * A periodic height field keeps the relief continuous even at the wrap seam. */
export function finishMap(kind: Finish, n: number) {
  const data = new Uint8Array(n * n * 4)
  const ages = ageField(n)
  const fibreField =
    kind === 'floor' || kind === 'wood' ? field(n, 6, Math.floor(n * 0.66), 79463) : undefined
  const heights = new Float32Array(n * n)
  let seed = 7293
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const grain = Array.from({ length: n }, random)
  // The distance between the closest two pores forms an irregular,
  // seamless grain network. Only needed while baking leather.
  const cells = 22
  const sites = kind === 'leather' ? leatherSites(cells, random) : undefined
  const tau = Math.PI * 2
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const k = j * n + i
      const x = i / n,
        y = j / n,
        u = tau * x,
        v = tau * y
      const dust = random() - 0.5
      const age = ages[k],
        fleck = ages[(n - 1 - i) * n + j]
      let albedo = 0.93,
        rough = finishes[kind][1] as number,
        height = dust * 0.33
      if (kind === 'wood' || kind === 'floor') {
        // Cut the planks from different parts of the log. Curved grain
        // changes at each end joint instead of continuing onto the next board.
        const plank = kind === 'floor'
        const row = Math.floor(y * 18)
        const board = 2 * x + (row % 3) / 3
        const tone = plank ? grain[(row * 2 + (Math.floor(board) % 2)) % n] - 0.5 : 0
        const warp = 1.53 * Math.sin(u + 3 * v + tone * 6) + 0.77 * Math.cos(2 * u - 4 * v) + age * 1.35
        const ring = (plank ? 34 : 10) * v + warp + 1.28 * Math.cos(v * 3 - Math.sin(u)) + 15 * tone
        const band = 0.5 + 0.5 * Math.sin(ring)
        const latewood = band * band * band * band
        const vein = Math.sin((plank ? 86 : 39) * v + 1.68 * warp + 1.35 * latewood + 24 * tone)
        const offset = (Math.floor(j + warp + 3 * tone) + n * 8) % n
        const fibre = fibreField![offset * n + i]
        const pores = Math.max(0, 0.41 * vein - dust - 0.48)
        height += fibre * 0.23 + vein * 0.12 - pores * 0.33
        albedo +=
          0.035 +
          0.067 * vein +
          0.132 * fibre +
          0.096 * dust -
          0.185 * latewood -
          0.31 * pores +
          0.073 * fleck
        rough += fibre * 0.07 - vein * 0.057 + age * 0.061 + pores * 0.32
        if (plank) {
          const joint = Math.min(
            Math.abs(18 * y - Math.round(18 * y)) * 0.2,
            Math.abs(board - Math.round(board)) * 1.8,
          )
          const recess = Math.max(0, 1 - (joint * n) / 3.6)
          albedo += tone * 0.39 - 0.38 * recess
          height -= recess * 0.81
          rough += recess * 0.18 + tone * 0.13 - 0.033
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
      } else if (kind === 'stone' || kind === 'marble') {
        const line = Math.abs(age + 0.08 * fleck + 0.026 * dust)
        const stripe = 1 - T.MathUtils.smoothstep(line, 0.005, 0.054)
        const plume = 1 - T.MathUtils.smoothstep(Math.abs(line - 0.14), 0.0, 0.07)
        const pocket = kind === 'stone' ? Math.max(0, 0.06 - random()) * 8 : 0
        height = height * 0.19 - 0.057 * stripe - pocket
        albedo += 0.068 * age - 0.25 * stripe - 0.095 * plume - 0.44 * pocket + 0.035 * dust
        rough += pocket + 0.08 * stripe + 0.037 * age
      } else if (kind === 'brick') {
        const row = Math.floor(8 * y),
          bed = 2 * x + 0.5 * (row % 2)
        const joint = Math.min(Math.abs(8 * y - Math.round(8 * y)), Math.abs(bed - Math.round(bed)) * 4)
        const mortar = 1 - T.MathUtils.smoothstep(joint, 0.045, 0.115)
        albedo += 0.13 * grain[row * 3 + Math.floor(bed)] - 0.15 * age + 0.19 * mortar + 0.17 * dust
        height += 0.2 * age - mortar * 0.85
      } else if (kind === 'glass' || kind === 'glaze') {
        const fleck = kind === 'glaze' ? Math.max(0, 0.014 - random()) * 16 : 0
        height = height * 0.1 + 0.025 * age - fleck
        albedo += 0.04 * dust - fleck
        rough += 0.04 * age + fleck
      } else if (kind === 'leather') {
        const s = x * cells + age * 0.33,
          t = y * cells + fleck * 0.42
        let first = 4,
          second = 4
        const origin = 2 * ((Math.floor(t) + 1) * (cells + 4) + Math.floor(s) + 1)
        for (let v = origin; v <= origin + 4 * (cells + 4); v += 2 * (cells + 4)) {
          for (let l = v; l < v + 6; l += 2) {
            const a = sites![l] - s,
              b = sites![l + 1] - t
            const d = a * a + b * b
            if (d < first) {
              second = first
              first = d
            } else if (d < second) second = d
          }
        }
        const seam = 1 - T.MathUtils.smoothstep(second - first, 0, 0.24)
        const crease = Math.max(0, 1 - Math.abs(age + 0.18 * fleck) * 12)
        height = 0.22 * dust - 0.32 * seam - 0.25 * crease
        albedo += 0.12 * age + 0.08 * dust - 0.092 * seam - 0.12 * crease
        rough += 0.08 * seam + 0.1 * crease - 0.07 * age
      } else if (kind === 'boucle') {
        const loops =
          Math.sin(26 * u + age * 7 + Math.sin(7 * v)) * Math.cos(24 * v + Math.sin(8 * u) + fleck * 5)
        const relief = loops * 0.49 + random() * 0.35
        height += relief
        albedo += 0.26 * relief + 0.13 * dust
        rough += 0.11 * relief
      } else if (kind === 'leaf') {
        // The midrib branches towards the tip. Offset the two ranks and
        // narrow the veins near the edge where they turn into the margin.
        const span = Math.abs(2 * x - 1)
        const branch = 14 * y - 2.7 * span - 0.9 * span * span + 0.14 * age + (x < 0.5 ? 0.24 : 0)
        const side = 1 - T.MathUtils.smoothstep(Math.abs(branch - Math.round(branch)), 0.0, 0.102)
        const rib = 1 - T.MathUtils.smoothstep(span, 0.003, 0.039 - 0.024 * y)
        const tissue = 0.5 + 0.5 * Math.cos(tau * (branch * 5 + 0.38 * fleck))
        const dry = T.MathUtils.smoothstep(span + 0.14 * age + 0.03 * dust, 0.945, 1.1)
        const line = (1 - 0.63 * span) * side
        height = 0.079 * dust + rib * 0.52 + line * 0.25 + 0.058 * tissue
        albedo += 0.32 * rib + 0.24 * line + 0.06 * tissue + 0.102 * age - 0.25 * dry
        rough += 0.13 * line - 0.12 * rib + 0.18 * dry
      } else if (kind === 'paper') {
        height *= 0.28
        albedo += 0.11 * dust + 0.035 * grain[j]
      } else if (kind === 'fabric') {
        const thread = Math.sin(38 * u) * Math.sin(38 * v)
        albedo += thread * 0.1 + dust * 0.2
        height += thread * 0.45
      } else if (kind === 'brass') {
        const scratch = (grain[j] - 0.5) * 0.84 + age * 0.22
        height += 0.18 * scratch
        const tarnish = Math.max(0, age - 0.17)
        albedo += 0.18 * scratch - 0.31 * tarnish
        rough += 0.23 * tarnish + 0.24 * scratch
      } else if (kind === 'plaster') {
        const pits = Math.max(0, -dust - 0.43) * 2.5
        height -= pits
        albedo += 0.13 * dust - pits + 0.036 * fleck
        rough += 0.06 * dust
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
