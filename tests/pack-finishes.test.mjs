import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { encodeFinishes } from '../bin/pack-textures.mjs'
import { decodeFinishes, preloadFinishes, finishTile } from '../dist/pack-finishes.js'
import { finishMap } from '../dist/effects-bake.js'
import { probePalette } from '../tools/pack-start.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const input = [
  { kind: 'wood', size: 192 },
  { kind: 'floor', size: 360 },
]

test('a verified palette supplies exact isolated live textures at matching densities only', async () => {
  const data = encodeFinishes(input)
  const pack = await decodeFinishes(data)
  assert.equal(pack.maps, input.length)
  data.fill(0)
  for (const { kind, size } of input) {
    const first = finishTile(kind, size, pack)
    assert.equal(first.userData.source, 'pack')
    const original = finishMap(kind, size)
    assert.deepEqual(first.image.data, original.image.data)
    first.image.data.fill(255)
    first.dispose()
    const second = finishTile(kind, size, pack)
    assert.deepEqual(second.image.data, original.image.data)
    second.dispose()
    original.dispose()
  }
  for (const [kind, size] of [
    ['brick', 192],
    ['floor', 252],
    ['wood', 128],
  ]) {
    const a = finishTile(kind, size, pack)
    assert.equal(a.userData.source, undefined)
    a.image.data.fill(0)
    a.dispose()
    const b = finishTile(kind, size)
    const expected = finishMap(kind, size)
    assert.deepEqual(b.image.data, expected.image.data)
    b.dispose()
    expected.dispose()
  }
})

test('corrupt, oversized and duplicate palettes are rejected before creating textures', async () => {
  const data = encodeFinishes(input)
  data[500] ^= 1
  await assert.rejects(decodeFinishes(data), /checksum/)
  await assert.rejects(decodeFinishes(encodeFinishes([input[0], input[0]])), /Invalid/)
  await assert.rejects(decodeFinishes(encodeFinishes([{ kind: 'floor', size: 128 }])), /Invalid/)
  await assert.rejects(decodeFinishes(new ArrayBuffer(4 * 1024 * 1024)), /Invalid/)
  await assert.rejects(decodeFinishes(new ArrayBuffer(3)), /Invalid/)
})

test('the optional loader uses a fixed local file, recovers on errors and stops on abort', async (t) => {
  const data = encodeFinishes(input)
  const errors = []
  const load = (args = {}) =>
    preloadFinishes('https://loft5.invalid/local', { ...args, onError: (e) => errors.push(e.message) })
  const fake = t.mock.method(globalThis, 'fetch', async () => new Response(data))
  assert.equal((await load()).maps, 2)
  const [url, opts] = fake.mock.calls[0].arguments
  assert.equal(url.href, 'https://loft5.invalid/local/finishes.l5f')
  assert.equal(opts.mode, 'same-origin')
  assert.equal(opts.redirect, 'error')
  assert.equal(await load({ signal: AbortSignal.abort() }), undefined)
  assert.equal(fake.mock.calls.length, 1)
  fake.mock.mockImplementation(async () => new Response('', { status: 404 }))
  assert.equal(await load(), undefined)
  fake.mock.mockImplementation(async () => new Response(new Uint8Array(4 * 1024 * 1024)))
  assert.equal(await load(), undefined)
  fake.mock.mockImplementation(
    async (_, options) =>
      new Promise((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(Error('timed out')), { once: true })
      }),
  )
  assert.equal(await load({ timeoutMs: 10 }), undefined)
  assert.deepEqual(errors, ['Finish request failed: 404', 'Invalid LOFT5 finish pack', 'timed out'])
})

test('finishes-only writes one palette and verifies its use by the 3D player', async (t) => {
  const parent = await mkdtemp(join(tmpdir(), 'loft5-finishes-'))
  t.after(() => rm(parent, { recursive: true, force: true }))
  const folder = join(parent, 'palette')
  const scene = join(root, 'examples/residence.json')
  const result = spawnSync(
    process.execPath,
    [join(root, 'bin/loft5.mjs'), 'pack', scene, folder, 'high', '--finishes-only'],
    { encoding: 'utf8', timeout: 30000 },
  )
  assert.equal(result.status, 0, result.stderr || result.stdout)
  const stats = JSON.parse(result.stdout)
  assert.deepEqual(await readdir(folder), ['finishes.l5f'])
  const decoded = await decodeFinishes(await readFile(join(folder, 'finishes.l5f')))
  assert.equal(decoded.maps, stats.palette.maps)
  assert.ok(decoded.maps > 1)
  await t.test(
    'packed and procedural first frames are pixel-identical',
    {
      skip: process.env.LOFT5_BROWSER_TESTS !== '1',
      timeout: 60000,
    },
    async () => {
      const [a, b] = await probePalette(scene, folder)
      assert.equal(a.fromPack, 0)
      assert.ok(b.fromPack > 0)
      assert.equal(a.maps, b.maps)
      assert.equal(a.hash, b.hash)
      assert.equal(a.triangles, b.triangles)
    },
  )
})
