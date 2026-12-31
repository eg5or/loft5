import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, writeFile, rm, symlink } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compose, validate, inventory, instantiate, audit } from '../dist/index.js'
import { privateLibrary } from '../bin/library.mjs'
import { walk } from '../bin/walk.mjs'

test('80 m² from a short brief keeps passages and reports omissions', async () => {
  const source = JSON.parse(await readFile(new URL('../examples/capture/brief-80.json', import.meta.url)))
  const a = compose(source)
  assert.deepEqual(a, compose(source))
  assert.equal(a.area, 80)
  assert.equal(a.plan.rooms.length, 5)
  assert.equal(a.estimated, true)
  assert.ok(a.warnings.length)
  const report = await walk(a.plan)
  assert.deepEqual(report.issues, [])
  assert.equal(report.rooms.length, 5)
  assert.ok(report.interactions.length >= 15)
})
test('new layouts with different numbers of rooms validate and keep dimensions', () => {
  for (let n = 1; n <= 10; n++) {
    const result = compose({ area: n * 16, rooms: Array(n).fill('office') })
    assert.deepEqual(validate(result.plan), [])
    assert.equal(result.plan.rooms.length, n)
    assert.ok(Math.abs(result.area - n * 16) < 0.05)
  }
  for (const fix of [
    { area: 2 },
    { rooms: [] },
    { style: '__proto__' },
    { rooms: ['hall'] },
    { height: 1.5 },
  ])
    assert.throws(() => compose({ rooms: ['office'], area: 20, ...fix }))
})
test('library returns isolated devices and includes portable physics, fixed and plant models', () => {
  const rows = inventory()
  assert.ok(new Set(rows.map((r) => r.asset)).size >= 56)
  for (const { asset } of rows) {
    const a = instantiate(asset, 'thing', [1, 2]),
      b = instantiate(asset, 'chair', [2, 3])
    a.size[0] = 100
    assert.notEqual(a.size[0], b.size[0])
  }
  assert.equal(inventory('prop.camera')[0].mass, 0.72)
  assert.ok(inventory('appliance.printer')[0].actions.includes('Powered'))
  assert.throws(() => instantiate('unknown', 'new', [0, 0]))
  const { plan } = compose({ rooms: ['office'], area: 25 })
  plan.objects[0].asset = 'local.custom'
  assert.deepEqual(
    audit(plan).warnings.map((w) => w.reason),
    ['custom-or-unknown-model'],
  )
  assert.equal(audit({ ...plan, rooms: [] }).ok, false)
})
test('private index rejects missing rights and escaping files, omits source and paths', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'library-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const file = join(root, 'local.json')
  const entry = {
    id: 'local.one',
    size: [1, 2, 1],
    license: 'private',
    proxy: 'shelf.library',
    model: 'private-object.glb',
    source: 'original-owner',
  }
  const check = async (patch) => {
    await writeFile(file, JSON.stringify({ version: 1, assets: [{ ...entry, ...patch }] }))
    return privateLibrary(file)
  }
  await writeFile(join(root, entry.model), 'dummy')
  await symlink(import.meta.filename, join(root, 'link.glb'))
  assert.doesNotMatch(JSON.stringify(await check({})), /private-object|original-owner/)
  for (const patch of [
    { license: '' },
    { model: 'link.glb' },
    { model: '../item.glb' },
    { size: [-1, 2, 3] },
    { proxy: 'shelf' },
  ])
    await assert.rejects(check(patch))
})
