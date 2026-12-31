import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'loft5-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  const cli = fileURLToPath(new URL('../bin/loft5.mjs', import.meta.url))
  const run = (status, ...args) => {
    const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' })
    assert.equal(r.status, status, r.stderr || r.stdout)
    return JSON.parse(r.stdout)
  }
  const plan = JSON.parse(readFileSync(new URL('../examples/reading.json', import.meta.url)))
  function save() {
    writeFileSync(join(cwd, 'in.json'), JSON.stringify(plan))
  }
  save()
  return { run, plan, save, cwd }
}

test('init and inspect in a separate project, with no overwrite', (t) => {
  const { run } = fixture(t)
  assert.equal(run(0, 'init', 'new.json').ok, true)
  assert.equal(run(1, 'init', 'new.json').ok, false)
  assert.equal(run(0, 'validate', 'new.json').ok, true)
  assert.deepEqual(run(0, 'inspect', 'in.json').rooms, ['returns', 'quiet'])
  assert.deepEqual(run(0, 'inspect', 'in.json', 'quiet').doors, ['hush'])
  assert.equal(run(0, 'inspect', 'in.json', 'hush').width, 1.02)
  assert.equal(run(1, 'inspect', 'in.json', 'missing').ok, false)
})

test('diagnostics identify the bad door coordinate, clearance or width', (t) => {
  const { run, plan, save } = fixture(t)
  const door = plan.doors[0]
  for (const [at, width, field] of [
    [[1, -0.5], 1, 'at[1]'],
    [[0.53, 0], 1, 'at[0]'],
    [[1.5, 0], 3.24, 'width'],
  ]) {
    Object.assign(door, { at, width })
    save()
    assert.equal(run(1, 'validate', 'in.json').issues[0].path, 'doors[0].' + field)
  }
  Object.assign(door, { at: [0.54, 0], width: 1 })
  save()
  assert.equal(run(0, 'validate', 'in.json').ok, true)
})

test('HTML includes a static safe plan, no external scripts and no overwrite', (t) => {
  const { run, plan, save, cwd } = fixture(t)
  plan.objects[0].id = '</script><script>window.injected=true</script>$&'
  save()
  const result = run(0, 'build', 'in.json', 'out.html')
  const html = readFileSync(join(cwd, 'out.html'), 'utf8')
  assert.equal(Buffer.byteLength(html), result.bytes)
  assert.ok(!html.includes(plan.objects[0].id))
  assert.doesNotMatch(html, /<script[^>]+src=/i)
  const embedded = html.match(/<script[^>]+id="plan"[^>]*>(.*?)<\/script>/s)
  assert.deepEqual(JSON.parse(embedded[1]), plan)
  assert.equal(run(1, 'build', 'in.json', 'out.html').ok, false)
  assert.equal(readFileSync(join(cwd, 'out.html'), 'utf8'), html)
})

test('furnish writes a new plan without replacing the original or existing files', (t) => {
  const { run, plan, save, cwd } = fixture(t)
  plan.rooms = [{ id: 'room', at: [0, 0], size: [5, 5] }]
  plan.doors = []
  plan.objects = []
  plan.props = []
  plan.windows = []
  plan.spawn = { at: [2.5, 2.7], yaw: 0 }
  save()
  const src = readFileSync(join(cwd, 'in.json'), 'utf8')
  const result = run(0, 'furnish', 'in.json', 'next.json', 'room', 'living')
  assert.ok(result.objects.length >= 2)
  assert.ok(result.props.length)
  assert.equal(run(0, 'validate', 'next.json').ok, true)
  assert.equal(run(1, 'furnish', 'in.json', 'in.json', 'room', 'living').ok, false)
  assert.equal(readFileSync(join(cwd, 'in.json'), 'utf8'), src)
  assert.equal(run(1, 'furnish', 'in.json', 'next.json', 'room', 'office').ok, false)
  assert.ok(run(0, 'catalog', 'presets').includes('bath'))
  assert.ok(run(0, 'catalog', 'props').some((p) => p.kind === 'camera'))
})
