import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import * as T from 'three'
import { decodeGeometry } from '../bin/pack-loader.mjs'
import { packGeometry } from '../bin/pack-geometry.mjs'
import { auditPack } from '../tools/pack-audit.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const cli = join(root, 'bin/loft5.mjs')

test('Meshopt preserves raw vertex bytes, triangle order, draw range and instances', async () => {
  const group = new T.Group()
  group.position.set(6, 0, -1)
  const geometry = new T.SphereGeometry(3, 30, 18)
  geometry.setDrawRange(3, 12)
  const material = new T.MeshBasicMaterial()
  const mesh = new T.InstancedMesh(geometry, material, 2)
  mesh.setMatrixAt(1, new T.Matrix4().makeTranslation(3, 2, 1))
  mesh.setColorAt(0, new T.Color(0.1, 0.2, 0.3))
  group.add(mesh, new T.Mesh(geometry, material))
  const result = await packGeometry(group)
  assert.ok(result.stats.meshoptBytes < result.stats.rawBytes)
  assert.equal(result.stats.shapes, 1)
  const manifest = { schema: 'loft5.pack/1', geometry: result.geometry }
  const decoded = await decodeGeometry(manifest, result.buffer)
  const clone = decoded.createMesh(0, material)
  assert.deepEqual(clone.instanceMatrix.array, mesh.instanceMatrix.array)
  assert.deepEqual(clone.instanceColor.array, mesh.instanceColor.array)
  assert.deepEqual(clone.matrix, mesh.matrixWorld)
  assert.deepEqual(clone.geometry.index.array, geometry.index.array)
  assert.deepEqual(clone.geometry.drawRange, geometry.drawRange)
  assert.equal(clone.geometry, decoded.createMesh(1, material).geometry)
  for (const name in geometry.attributes)
    assert.deepEqual(clone.geometry.attributes[name].array, geometry.attributes[name].array)
  const corrupt = Buffer.from(result.buffer)
  corrupt[0] ^= 1
  await assert.rejects(decodeGeometry(manifest, corrupt), /checksum/)
  result.geometry.blocks[0].count = 2 ** 31
  await assert.rejects(decodeGeometry(manifest, result.buffer), /Invalid/)
})

test('pack CLI compares two complete Basis variants offline and never overwrites', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'loft5-pack-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const folder = join(dir, 'bundle')
  const args = [cli, 'pack', join(root, 'examples/studio.json'), folder, 'low']
  const res = spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 60000 })
  const stats = JSON.parse(res.stdout)
  assert.equal(res.status, 0, res.stderr || res.stdout)
  assert.ok(stats.geometry.exact)
  assert.ok(stats.finishes.maps > 0)
  const manifestPath = join(folder, 'manifest.json')
  const before = await readFile(manifestPath, 'utf8')
  const manifest = JSON.parse(before)
  const decoded = await decodeGeometry(manifest, await readFile(join(folder, manifest.geometry.file)))
  assert.equal(decoded.geometries.length, stats.geometry.shapes)
  assert.equal(manifest.finishes.length, stats.finishes.maps * 2)
  for (const entry of manifest.finishes) {
    const file = await readFile(join(folder, entry.file))
    assert.equal(file.byteLength, entry.bytes)
    assert.equal(file.subarray(1, 7).toString(), 'KTX 20')
    assert.ok(entry.mipBytes.astc4x4 < entry.mipBytes.rgba)
    assert.equal(entry.mipBytes.etc2, entry.mipBytes.bc7)
    assert.ok(entry.levels > 1 && entry.maeRgba.length === 4)
  }
  const again = spawnSync(process.execPath, args, { encoding: 'utf8' })
  assert.notEqual(again.status, 0)
  assert.match(again.stdout + again.stderr, /new output directory/)
  assert.equal(before, await readFile(manifestPath, 'utf8'))
  await t.test(
    'Three draws the meshes and compares decoded GPU pixels for every KTX2 map',
    {
      skip: process.env.LOFT5_BROWSER_TESTS !== '1',
      timeout: 60000,
    },
    async () => {
      const result = await auditPack(folder)
      assert.ok(result.calls > 0 && result.triangles > 0)
      assert.equal(result.maps.length, manifest.finishes.length)
      assert.ok(result.psnrDb.uastc > 20 && result.psnrDb.etc1s > 16)
    },
  )
})
