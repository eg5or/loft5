import { mkdir, readFile, writeFile, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { compile } from '../dist/index.js'
import { buildScene, release } from '../dist/scene.js'
import { checked } from './project.mjs'
import { packGeometry, sha256 } from './pack-geometry.mjs'
import { encodeFinishes, packTextures, usedFinishes } from './pack-textures.mjs'

const usage = 'loft5 pack PLAN.json NEW_DIR [low|medium|high] [--finishes-only]'
const out = (value) => console.log(JSON.stringify(value))

export async function pack(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0]))
    return out({
      usage,
      outputs: ['manifest.json', 'finishes.l5f', 'geometry.bin', '*-uastc.ktx2', '*-etc1s.ktx2'],
      scope: 'Live lossless finish palette plus optional offline Meshopt and KTX2 comparison.',
    })
  const paletteOnly = args.at(-1) === '--finishes-only'
  if (paletteOnly) args = args.slice(0, -1)
  const [file, dir, quality = 'high'] = args
  if (!file?.endsWith('.json') || !dir || args.length > 3 || !['low', 'medium', 'high'].includes(quality))
    throw Error('Usage: ' + usage)
  const existing = await lstat(dir).catch((err) => {
    if (err.code !== 'ENOENT') throw err
  })
  if (existing) throw Error('Use a new output directory')
  const source = await readFile(file)
  const world = compile(checked(JSON.parse(source)))
  const { scene } = buildScene(world)
  let result, maps
  try {
    if (!paletteOnly) result = await packGeometry(scene)
    maps = usedFinishes(scene, world, quality)
  } finally {
    release(scene)
  }
  const exact = encodeFinishes(maps)
  const palette = {
    file: 'finishes.l5f',
    maps: maps.length,
    bytes: exact.length,
    gzipBytes: gzipSync(exact).length,
    sha256: sha256(exact),
  }
  const save = (name, bytes) => writeFile(join(dir, name), bytes, { flag: 'wx', mode: 0o600 })
  if (paletteOnly) {
    await mkdir(dir, { mode: 0o700 })
    await save(palette.file, exact)
    return out({ ok: true, dir, quality, palette })
  }
  const textures = await packTextures(maps, exact)
  const manifest =
    JSON.stringify({
      schema: 'loft5.pack/1',
      quality,
      sourceSha256: sha256(source),
      palette,
      geometry: result.geometry,
      finishes: textures.entries,
    }) + '\n'
  await mkdir(dir, { mode: 0o700 })
  await save(palette.file, exact)
  await save('geometry.bin', result.buffer)
  for (const [name, bytes] of textures.payloads) await save(name, bytes)
  // Only a completed pack gets a manifest.
  await save('manifest.json', manifest)
  return out({
    ok: true,
    dir,
    quality,
    palette,
    geometry: result.stats,
    finishes: textures.stats,
    manifestBytes: Buffer.byteLength(manifest),
    manifestGzipBytes: gzipSync(manifest).length,
  })
}
