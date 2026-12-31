import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  readFileSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  symlinkSync,
  renameSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { walk } from '../bin/walk.mjs'

const cli = fileURLToPath(new URL('../bin/loft5.mjs', import.meta.url))
const example = (name) => JSON.parse(readFileSync(new URL('../examples/' + name + '.json', import.meta.url)))
const browserTests = process.env.LOFT5_BROWSER_TESTS === '1'

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'loft5-tools-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  const file = (name) => join(cwd, name)
  const save = (name, value) =>
    writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value))
  const load = (name) => JSON.parse(readFileSync(file(name)))
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' })
    assert.equal(result.status, status, result.stderr || result.stdout)
    return JSON.parse(result.stdout)
  }
  async function connect() {
    const client = new Client({ name: 'local-test', version: '1' })
    await client.connect(
      new StdioClientTransport({ command: process.execPath, args: [cli, 'mcp', 'in.json'], cwd }),
    )
    t.after(() => client.close())
    return client
  }
  save('in.json', example('reading'))
  return { file, load, save, run, connect }
}

test('CLI imports measured plans in millimetres and safe HTML data without executing scripts', (t) => {
  const { run, load, save, file } = fixture(t)
  const input = {
    version: 1,
    units: 'mm',
    height: 2850,
    spawn: { at: [1600, 3200], yaw: 45 },
    rooms: [{ id: 'hall', at: [0, 0], size: [3800, 4000] }],
    doors: [],
    objects: [],
    props: [{ id: 'case', at: [2000, 1000], kind: 'box', size: [150, 200, 130], mass: 0.17 }],
    windows: [{ id: 'pane', room: 'hall', side: 'north', offset: 950, width: 1200, height: 1000, sill: 900 }],
  }
  save('mm.json', input)
  run(0, 'import', 'mm.json', 'm.json')
  const plan = load('m.json')
  assert.equal(plan.height, 2.85)
  assert.deepEqual(plan.spawn, { at: [1.6, 3.2], yaw: 45 })
  assert.equal(plan.props[0].mass, 0.17)
  assert.equal(plan.windows[0].sill, 0.9)
  assert.equal(run(0, 'inspect', 'm.json', 'hall').props[0], 'case')
  run(0, 'build', 'm.json', 'player.html')
  const exported = readFileSync(file('player.html'), 'utf8')
  save('source.html', '<script>throw Error("unexpected execution")</script>' + exported)
  run(0, 'import', 'source.html', 'copy.json')
  assert.deepEqual(load('copy.json'), plan)
  run(1, 'import', 'source.html', 'copy.json')
  save('bad.html', '<script>window.plan={}</script>')
  run(1, 'import', 'bad.html', 'bad.json')
  assert.equal(existsSync(file('bad.json')), false)
})

test('CLI atomic edits reject unknown fields, invalid geometry and changing ids', (t) => {
  const { run, load, save } = fixture(t)
  const broken = load('in.json')
  broken.doors[0].at[1] = 0.5
  save('broken.json', broken)
  run(1, 'validate', 'broken.json')
  run(0, 'edit', 'broken.json', 'hush', '{"at":[1.45,0]}')
  run(0, 'validate', 'broken.json')
  run(0, 'create', 'scene.json')
  run(0, 'init', 'other.json')
  assert.notEqual(load('scene.json').id, load('other.json').id)
  run(0, 'edit', 'scene.json', 'softbox', '{"color":"#ABCDEF","yaw":0}')
  const before = load('scene.json')
  for (const patch of ['{"id":"other"}', '{"__proto__":{"id":"other"}}', '{"typo":1}', '[]', 'null'])
    run(1, 'edit', 'scene.json', 'softbox', patch)
  const bad = run(1, 'edit', 'scene.json', 'softbox', '{"at":[3.38,1.21]}')
  assert.deepEqual(new Set(bad.issues[0].ids), new Set(['softbox', 'editing']))
  assert.deepEqual(load('scene.json'), before)
  const result = run(0, 'optimize', 'scene.json', 'compact.json')
  assert.ok(result.bytes < result.inputBytes)
  assert.equal(run(0, 'inspect', 'compact.json', 'softbox').color, '#abcdef')
  assert.deepEqual(run(0, 'inspect', 'compact.json'), run(0, 'inspect', 'scene.json'))
  run(1, 'optimize', 'scene.json', 'compact.json')
})

test('MCP only sees a bound project, rejects stale edits and symlink replacements', async (t) => {
  const { connect, load, file, save } = fixture(t)
  const plan = load('in.json')
  plan.rooms[0].ownerNotes = 'keep this local'
  save('in.json', plan)
  const client = await connect()
  assert.deepEqual((await client.listTools()).tools.map((tool) => tool.name).sort(), [
    'audit_scene',
    'edit_item',
    'furnish_room',
    'inspect_item',
    'scene_info',
    'snapshot',
    'suggest_layout',
  ])
  const call = (name, args = {}) => client.callTool({ name, arguments: args })
  const info = JSON.parse((await call('scene_info')).content[0].text)
  assert.equal((await call('scene_info', { path: '../private.json' })).isError, true)
  assert.deepEqual(info.rooms, ['returns', 'quiet'])
  assert.equal(info.objects, load('in.json').objects.length)
  assert.equal((await call('inspect_item', { id: '../in.json' })).isError, true)
  const room = JSON.parse((await call('inspect_item', { id: 'returns' })).content[0].text)
  assert.equal(room.item.room.ownerNotes, undefined)
  assert.ok(room.item.objects.includes('counter'))
  const args = { id: 'glow', revision: info.revision, patch: { on: false } }
  assert.equal((await call('edit_item', { ...args, patch: { id: 'new' } })).isError, true)
  assert.equal((await call('edit_item', args)).isError, undefined)
  assert.equal(load('in.json').objects.find((item) => item.id === args.id).on, false)
  assert.equal(load('in.json').rooms[0].ownerNotes, 'keep this local')
  const stale = await call('edit_item', { ...args, patch: { on: true } })
  assert.equal(stale.isError, true)
  assert.match(stale.content[0].text, /Stale/)
  renameSync(file('in.json'), file('private.json'))
  symlinkSync(file('private.json'), file('in.json'))
  const result = await call('scene_info')
  assert.equal(result.isError, true)
  assert.doesNotMatch(result.content[0].text, /private|in\.json|returns/)
})

for (const name of ['reading', 'apartment', 'studio']) {
  test('walk visits and interacts with every accessible item in ' + name, async () => {
    const plan = example(name)
    const source = structuredClone(plan)
    const result = await walk(plan)
    assert.equal(result.ok, true, JSON.stringify(result.issues))
    assert.ok(result.steps > 0)
    assert.deepEqual(
      result.rooms.map((item) => item.id),
      plan.rooms.map((item) => item.id),
    )
    assert.equal(
      result.accessible.length,
      plan.objects.length + plan.doors.length + (plan.props?.length ?? 0),
    )
    assert.ok(result.interactions.some((i) => i.action === 'stand'))
    assert.ok(result.interactions.some((i) => i.action === 'open'))
    if (plan.objects.some((o) => o.type === 'stairs'))
      assert.ok(result.interactions.some((i) => i.action === 'climb'))
    assert.deepEqual(plan, source)
  })
}

test('walk reaches a cabinet, uses it and replaces the item on its actual support', async () => {
  const plan = example('reading')
  Object.assign(
    plan.objects.find((o) => o.id === 'counter'),
    { type: 'cabinet', yaw: 90, size: [1.64, 0.86, 0.8] },
  )
  plan.props = [{ id: 'tea', kind: 'mug', size: [0.12, 0.13, 0.09], at: [2.86, 1.21], y: 0.86 }]
  const result = await walk(plan)
  assert.equal(result.ok, true, JSON.stringify(result.issues))
  for (const action of ['open', 'close', 'take', 'place', 'drop'])
    assert.ok(
      result.interactions.some((i) => i.action === action),
      action,
    )
})

test('walk reports blocked rooms, dropped IDs, moved items and fixes against baseline', (t) => {
  const { run, save, load } = fixture(t)
  const before = run(0, 'walk', 'in.json')
  save('before.json', before)
  const changed = load('in.json')
  changed.doors = []
  changed.objects.find((item) => item.id === 'counter').at[0] -= 0.1
  save('closed.json', changed)
  const blocked = run(1, 'walk', 'closed.json', 'before.json')
  assert.ok(blocked.issues.some((i) => i.id === 'quiet' && i.code === 'unreachable-room'))
  assert.ok(blocked.issues.some((i) => i.id === 'glow' && i.code === 'unreachable-item'))
  assert.ok(blocked.comparison.regressions.some((i) => i.code === 'missing-id' && i.id === 'hush'))
  assert.deepEqual(blocked.comparison.moved, [{ id: 'counter', delta: [-0.1, 0] }])
  save('blocked.json', { walk: blocked })
  const fixed = run(0, 'walk', 'in.json', 'blocked.json')
  assert.deepEqual(fixed.comparison.regressions, [])
  assert.ok(fixed.comparison.resolved.some((i) => i.id === 'glow'))
})

test('a valid door graph is insufficient when furniture blocks the actual path', async () => {
  const plan = example('reading')
  plan.objects.push({ id: 'barricade', type: 'box', at: [1.45, 0.27], size: [1.7, 2.5, 0.3] })
  const report = await walk(plan)
  assert.equal(report.ok, false)
  assert.ok(report.issues.some((i) => i.id === 'quiet' && i.code === 'unreachable-room'))
})

test(
  'diagnose writes local PNGs, profiles each effect and resumes after visibility changes',
  { skip: !browserTests },
  (t) => {
    const { file, run, load } = fixture(t)
    const result = run(0, 'diagnose', 'in.json', 'shots')
    assert.deepEqual(result, load('shots/report.json'))
    assert.equal(result.shots.length, result.walk.rooms.length + 1)
    for (const view of result.shots) {
      assert.ok(
        view.calls > 0 &&
          view.triangles > 0 &&
          view.lights > 0 &&
          view.memory.geometryBytes > 0 &&
          view.fps > 0,
      )
      assert.equal(readFileSync(file('shots/' + view.file)).toString('hex', 0, 8), '89504e470d0a1a0a')
    }
    assert.equal(result.background.ok, true)
    assert.ok(result.background.lifecycle.every((e) => e.trusted))
    for (const key of ['exposure', 'volume', 'reflections', 'bloom', 'pbr', 'contacts', 'indirect']) {
      const sample = result.profile.effects[key]
      assert.ok(sample.visual.changedPercent >= 0 && sample.visual.changedPercent <= 100)
      assert.ok(sample.ms > 0 && Number.isFinite(sample.deltaMs))
    }
    run(1, 'diagnose', 'in.json', 'shots')
  },
)

test('MCP returns a room snapshot inline', { skip: !browserTests }, async (t) => {
  const client = await fixture(t).connect()
  const result = await client.callTool({ name: 'snapshot', arguments: { room: 'quiet' } })
  assert.equal(result.content[0].type, 'image', result.content[0].text)
  assert.equal(Buffer.from(result.content[0].data, 'base64').toString('hex', 0, 8), '89504e470d0a1a0a')
})

test('MCP layout suggestions are read-only and writes need the same revision', async (t) => {
  const { connect, save, load } = fixture(t)
  const data = {
    version: 1,
    units: 'm',
    height: 2.9,
    style: 'residence',
    rooms: [{ id: 'room', at: [0, 0], size: [6, 5], ownerNotes: 'sensitive-label' }],
    doors: [],
    objects: [],
    spawn: { at: [3, 3.8], yaw: 0 },
  }
  save('in.json', data)
  const client = await connect(),
    args = { room: 'room', role: 'living' }
  const call = (name, args) => client.callTool({ name, arguments: args })
  const tools = (await client.listTools()).tools
  const hint = (name) => tools.find((tool) => tool.name === name).annotations.readOnlyHint
  assert.ok(hint('audit_scene'))
  assert.ok(hint('suggest_layout'))
  assert.equal(hint('furnish_room'), false)
  const preview = await call('suggest_layout', args)
  assert.ok(!preview.isError)
  assert.ok(!preview.content[0].text.includes('sensitive-label'))
  const suggestion = JSON.parse(preview.content[0].text)
  assert.equal(suggestion.applied, false)
  assert.ok(suggestion.items.length > 1)
  assert.deepEqual(load('in.json'), data)
  assert.equal((await call('furnish_room', args)).isError, true)
  const request = { ...args, revision: suggestion.revision }
  const applied = JSON.parse((await call('furnish_room', request)).content[0].text)
  assert.equal(applied.applied, true)
  assert.deepEqual(applied.items, suggestion.items)
  const result = load('in.json')
  assert.equal(result.rooms[0].ownerNotes, 'sensitive-label')
  assert.equal(result.objects.length + result.props.length, suggestion.items.length)
  assert.equal((await call('furnish_room', request)).isError, true)
  assert.deepEqual(load('in.json'), result)
})
