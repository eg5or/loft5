import { NodeBasisEncoder } from 'ktx2-encoder'
import { gzipSync } from 'node:zlib'
import { finishMap, finishes } from '../dist/effects-bake.js'
import { budgets } from '../dist/effects-zones.js'
import { sha256 } from './pack-geometry.mjs'

// Mirror effects.collect and zoneCache.register/load. Include only materials
// used in this scene. The dynamic light field stays with the runtime.
export function usedFinishes(scene, world, quality) {
  const rooms = new Map(world.plan.rooms.map((room) => [room.id, room]))
  const used = new Set()
  function visit(node, zone, surface) {
    if (node.userData.loftBody || node.userData.pickThrough) return
    zone = node.userData.zone ?? zone
    surface = node.userData.surface ?? surface
    const room = rooms.get(zone)
    if (
      node.isMesh &&
      room &&
      surface &&
      surface !== 'glass' &&
      Object.hasOwn(finishes, surface) &&
      node.material.isMeshStandardMaterial
    ) {
      const kind =
        node.material.emissive.getHex() !== 0 ? 'fabric' : (node.material.userData.finish?.pattern ?? surface)
      const finish = kind === 'floor' && room.floorType && room.floorType !== 'wood' ? room.floorType : kind
      if (!Object.hasOwn(finishes, finish)) throw Error('Unknown surface')
      used.add(finish)
    }
    for (const child of node.children) visit(child, zone, surface)
  }
  visit(scene)
  const { detail } = budgets[quality]
  return [...used]
    .sort()
    .map((kind) => ({ kind, size: kind === 'floor' ? (detail === 128 ? 252 : 360) : detail }))
}

// Direct Basis API (ktx2-encoder 0.6). Preserve the fourth slope channel,
// generate linear wrapping mips and suppress the CLI status banner.
function encode(basis, rgba, size, uastc) {
  const encoder = new basis.BasisEncoder()
  try {
    encoder.setDebug(false)
    encoder.setStatusOutput(false)
    encoder.setCreateKTX2File(true)
    encoder.setUASTC(uastc)
    if (uastc) {
      encoder.setPackUASTCFlags(2)
      encoder.setKTX2UASTCSupercompression(true)
    } else {
      encoder.setQualityLevel(200)
      encoder.setETC1SCompressionLevel(2)
    }
    encoder.setForceAlpha(true)
    encoder.setPerceptual(false)
    encoder.setKTX2AndBasisSRGBTransferFunc(false)
    encoder.setMipGen(true)
    encoder.setMipSRGB(false)
    encoder.setMipWrapping(true)
    if (encoder.setSliceSourceImage(0, rgba, size, size, 0) === false)
      throw Error('Failed to load RGBA pixels')
    const data = new Uint8Array(rgba.length * 2 + 65536)
    const length = encoder.encode(data)
    if (!length) throw Error('KTX2 encoding failed')
    return data.slice(0, length)
  } finally {
    encoder.delete()
  }
}

const targets = { rgba: 13, etc2: 1, bc3: 3, bc7: 6, astc4x4: 10 }
const round = (n) => Math.round(n * 100) / 100
function metrics(sum) {
  return {
    psnrDb: sum.squared ? round(10 * Math.log10((255 * 255 * sum.pixels * 4) / sum.squared)) : null,
    maeRgba: sum.absolute.map((v) => round(v / sum.pixels)),
    maxError: sum.max,
    mipBytes: sum.mipBytes,
  }
}
function empty() {
  return {
    pixels: 0,
    squared: 0,
    absolute: [0, 0, 0, 0],
    max: 0,
    mipBytes: Object.fromEntries(Object.keys(targets).map((k) => [k, 0])),
  }
}
function verify(basis, src, size, ktx, all) {
  const file = new basis.KTX2File(ktx)
  try {
    const levels = Math.floor(Math.log2(size)) + 1
    if (
      !file.isValid() ||
      file.getWidth() !== size ||
      file.getHeight() !== size ||
      file.getLevels() !== levels ||
      !file.getHasAlpha() ||
      file.isSRGB() ||
      !file.startTranscoding()
    )
      throw Error('Invalid KTX2 map')
    const result = empty()
    for (const [name, target] of Object.entries(targets)) {
      for (let level = 0; level < levels; level++) {
        const count = file.getImageTranscodedSizeInBytes(level, 0, 0, target)
        const side = Math.max(1, size >> level)
        if (count !== (name === 'rgba' ? side * side * 4 : Math.ceil(side / 4) ** 2 * 16))
          throw Error('Invalid GPU block count for ' + name)
        const buffer = new Uint8Array(count)
        if (!file.transcodeImage(buffer, level, 0, 0, target, 0, -1, -1))
          throw Error('Failed to transcode ' + name + ' mip ' + level)
        result.mipBytes[name] += count
        all.mipBytes[name] += count
        if (level !== 0 || name !== 'rgba') continue
        for (let i = 0; i < buffer.length; i++) {
          const error = Math.abs(buffer[i] - src[i])
          result.max = Math.max(result.max, error)
          result.squared += error * error
          result.absolute[i % 4] += error
        }
      }
    }
    result.pixels = size * size
    all.pixels += result.pixels
    all.squared += result.squared
    all.max = Math.max(all.max, result.max)
    for (let i = 0; i < 4; i++) all.absolute[i] += result.absolute[i]
    return { levels, ...metrics(result) }
  } finally {
    file.close()
    file.delete()
  }
}

// A single first-load file, without model names, transforms, individual URLs or
// Basis decoder dependencies. The variant index and texels are verified together.
export function encodeFinishes(maps) {
  const header = Buffer.from(JSON.stringify({ schema: 'loft5.finish/1', maps }) + '\n')
  const payload = Buffer.concat([
    header,
    ...maps.map(({ kind, size }) => {
      const texture = finishMap(kind, size)
      try {
        return texture.image.data
      } finally {
        texture.dispose()
      }
    }),
  ])
  return Buffer.concat([payload, Buffer.from(sha256(payload), 'hex')])
}

export async function packTextures(maps, exact = encodeFinishes(maps)) {
  const basis = await new NodeBasisEncoder().init()
  const entries = [],
    payloads = new Map()
  const stats = { maps: maps.length, baseRgbaBytes: 0, baseGzipBytes: 0 }
  const sums = { uastc: empty(), etc1s: empty() }
  let offset = exact.indexOf(10) + 1
  for (const { kind, size } of maps) {
    const rgba = exact.subarray(offset, offset + size * size * 4)
    offset += rgba.length
    stats.baseRgbaBytes += rgba.length
    stats.baseGzipBytes += gzipSync(rgba).length
    for (const [codec, sum] of Object.entries(sums)) {
      const bytes = encode(basis, rgba, size, codec === 'uastc')
      const file = kind + '-' + codec + '.ktx2'
      const report = verify(basis, rgba, size, bytes, sum)
      entries.push({ kind, size, codec, file, bytes: bytes.length, sha256: sha256(bytes), ...report })
      payloads.set(file, bytes)
    }
  }
  for (const [codec, sum] of Object.entries(sums)) {
    const matches = entries.filter((e) => e.codec === codec)
    if (matches.length)
      stats[codec] = {
        bytes: matches.reduce((n, e) => n + e.bytes, 0),
        ...metrics(sum),
        worstMap: matches.reduce((a, b) => ((a.psnrDb ?? Infinity) < (b.psnrDb ?? Infinity) ? a : b)).kind,
      }
  }
  return { entries, payloads, stats }
}
