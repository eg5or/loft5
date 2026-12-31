import { mkdir, readFile, writeFile, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { compile } from '../dist/index.js'
import { buildScene, release } from '../dist/scene.js'
import { checked } from './project.mjs'
import { packGeometry, sha256 } from './pack-geometry.mjs'
import { packTextures, usedFinishes } from './pack-textures.mjs'

const usage = 'loft5 pack PLAN.json NEW_DIR [low|medium|high]'
const out = (value) => console.log(JSON.stringify(value))

export async function pack(args) {
  if (args.length === 1 && ['--help', '-h'].includes(args[0]))
    return out({
      usage,
      outputs: ['manifest.json', 'geometry.bin', '*-uastc.ktx2', '*-etc1s.ktx2'],
      scope: 'Offline mesh and finish map comparison. No changes to the player.',
    })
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
    result = await packGeometry(scene)
    maps = usedFinishes(scene, world, quality)
  } finally {
    release(scene)
  }
  const textures = await packTextures(maps)
  const manifest =
    JSON.stringify({
      schema: 'loft5.pack/1',
      quality,
      sourceSha256: sha256(source),
      geometry: result.geometry,
      finishes: textures.entries,
    }) + '\n'
  const save = (name, bytes) => writeFile(join(dir, name), bytes, { flag: 'wx', mode: 0o600 })
  await mkdir(dir, { mode: 0o700 })
  await save('geometry.bin', result.buffer)
  for (const [name, bytes] of textures.payloads) await save(name, bytes)
  // Only a completed pack gets a manifest.
  await save('manifest.json', manifest)
  return out({
    ok: true,
    dir,
    quality,
    geometry: result.stats,
    finishes: textures.stats,
    manifestBytes: Buffer.byteLength(manifest),
    manifestGzipBytes: gzipSync(manifest).length,
  })
}
