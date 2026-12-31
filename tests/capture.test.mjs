import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { chromium } from 'playwright'
import { calibrate, traceRaster, assemble, dxf, lidar } from '../bin/capture-plan.mjs'
import { comparePixels } from '../bin/capture-media.mjs'
import { stereo, toPLY } from '../bin/capture-stereo.mjs'
import { walk } from '../bin/walk.mjs'

const cli = fileURLToPath(new URL('../bin/loft5.mjs', import.meta.url))
const example = (name) => fileURLToPath(new URL('../examples/capture/' + name, import.meta.url))
function session(t) {
  const root = mkdtempSync(join(tmpdir(), 'loft5-capture-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const load = (path) => JSON.parse(readFileSync(join(root, path)))
  const save = (path, data) =>
    writeFileSync(join(root, path), typeof data === 'string' ? data : JSON.stringify(data))
  function run(status, ...args) {
    const res = spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', timeout: 45000 })
    assert.equal(res.status, status, res.stderr || res.stdout)
    return JSON.parse(res.stdout)
  }
  return { root, load, save, run }
}
test('image calibration keeps independent axes, measured ceiling and a cross-check', () => {
  const raw = {
    rectangles: [
      [15, 20, 415, 395],
      [415, 20, 815, 395],
    ],
    gaps: [
      [
        [415, 95],
        [415, 170],
      ],
    ],
  }
  assert.throws(() => calibrate(raw), /Scale/)
  const cfg = {
    height: 3,
    scaleX: [400, 4],
    scaleZ: [75, 1],
    checks: [{ a: [15, 20], b: [415, 20], meters: 3.95 }],
  }
  const { plan, evidence } = assemble(calibrate(raw, cfg), cfg)
  assert.deepEqual(plan.rooms[1].size, [4, 5])
  assert.equal(plan.doors[0].width, 1)
  assert.equal(plan.doors[0].at[1], 1.5)
  assert.equal(evidence.confidence.height, 'measured')
  assert.equal(evidence.checks[0].error, 0.05)
  assert.equal(evidence.warnings.length, 3)
  assert.throws(() => traceRaster({ width: 100, height: 100, ink: new Uint8Array(10000) }), /Inconclusive/)
  assert.throws(
    () =>
      assemble({
        rectangles: [
          [0, 0, 3, 3],
          [2, 2, 4, 4],
        ],
      }),
    /Invalid plan/,
  )
})
test('DXF joins two closed ROOM outlines in mm, rejects diagonal or ambiguous geometry', async () => {
  const room = (x) => [
    0,
    'LWPOLYLINE',
    8,
    'ROOM',
    70,
    1,
    10,
    x,
    20,
    0,
    10,
    x + 4000,
    20,
    0,
    10,
    x + 4000,
    20,
    3000,
    10,
    x,
    20,
    3000,
  ]
  const data = [
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$INSUNITS',
    70,
    4,
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
    ...room(0),
    ...room(4000),
    0,
    'LINE',
    8,
    'DOOR',
    10,
    4000,
    20,
    850,
    11,
    4000,
    21,
    1750,
    0,
    'LINE',
    8,
    'WINDOW',
    10,
    800,
    20,
    3000,
    11,
    2100,
    21,
    3000,
    0,
    'ENDSEC',
    0,
    'EOF',
  ].join('\n')
  const { plan, evidence } = assemble(dxf(data))
  assert.deepEqual(plan.rooms[0].size, [4, 3])
  assert.equal(plan.windows[0].side, 'north')
  assert.equal(plan.doors[0].width, 0.9)
  assert.equal(evidence.confidence.height, 'assumed')
  assert.ok((await walk(plan)).ok)
  assert.throws(() => dxf(data.replace('$INSUNITS', 'UNKNOWN')), /source units/)
  assert.throws(() => dxf(data.replace('4000', '4001')), /axis-aligned/)
})
test('RoomPlan measurements recover aligned walls, window sill, furniture, and reject multi-level input', () => {
  const surface = (x, z, w, y = 1.4, h = 2.8, dir = 0) => ({
    dimensions: [w, h, 0],
    transform: [1 - dir, 0, dir, 0, 0, 1, 0, 0, -dir, 0, 1 - dir, 0, x, y, z, 1],
  })
  const rect = (x) => ({
    walls: [
      surface(x + 2, 0, 4),
      surface(x + 2, 3, 4),
      surface(x, 1.5, 3, 1.4, 2.8, 1),
      surface(x + 4, 1.5, 3, 1.4, 2.8, 1),
    ],
  })
  const data = {
    rooms: [
      {
        ...rect(0),
        doors: [surface(4, 1.5, 1, 1, 2, 1)],
        windows: [surface(1.3, 0, 1.2, 1.5, 1.3)],
        objects: [{ ...surface(1, 0.7, 1), dimensions: [1, 0.8, 0.7], category: { table: {} } }],
      },
      rect(4.12),
    ],
  }
  const result = assemble(lidar(data))
  assert.equal(result.plan.height, 2.8)
  assert.equal(result.plan.doors.length, 1)
  assert.deepEqual(result.plan.doors[0].at, [4.06, 1.5])
  assert.equal(result.plan.windows[0].sill, 0.85)
  assert.equal(result.plan.objects[0].type, 'table')
  assert.equal(result.evidence.snapped.length, 1)
  assert.equal(result.evidence.confidence.height, 'estimated')
  data.rooms[1].story = 2
  assert.throws(() => lidar(data), /stories/)
})
test('stereo recovers known metric depth with consistency checks and flags flat surfaces', () => {
  function image(d) {
    const rgba = Buffer.alloc(96 * 64 * 4)
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 96; x++) {
        const k = x + d + y * 96
        const c = Math.floor((Math.sin(k * 501.17) * 0.5 + 0.5) * 255)
        rgba.fill(c, (x + y * 96) * 4, (x + y * 96 + 1) * 4)
      }
    return { width: 96, height: 64, rgba }
  }
  const a = image(0),
    b = image(4)
  const { points, stats } = stereo(a, b, 0.2, 90)
  assert.equal(stats.medianDepth, 2.4)
  assert.ok(stats.matchedFraction > 0.65)
  assert.ok(toPLY(points).includes('element vertex ' + points.length))
  assert.equal(comparePixels(a, a).metrics.rgbMAE, 0)
  assert.ok(comparePixels(a, b).metrics.gradientMAE > 10)
  a.rgba.fill(30)
  assert.throws(() => stereo(a, a, 0.2, 90), /Insufficient/)
})
test('review imports only confirmed finish fields into a new plan, preserving the original', (t) => {
  const { root, run, load, save } = session(t)
  const initial = JSON.parse(readFileSync(new URL('../examples/apartment.json', import.meta.url)))
  save('scene.json', initial)
  const edit = {
    room: initial.rooms[0].id,
    apply: true,
    wall: '#212122',
    floor: '#b44f41',
    floorType: 'wood',
    items: 'private',
    preview: 'data:image/jpeg;base64,private',
  }
  save('apply.json', [edit])
  run(0, 'capture', 'apply', 'scene.json', 'apply.json', 'out.json')
  assert.equal(load('out.json').rooms[0].wall, edit.wall)
  assert.equal(JSON.stringify(load('out.json')).includes('private'), false)
  assert.deepEqual(load('scene.json'), initial)
  run(1, 'capture', 'apply', 'scene.json', 'apply.json', 'out.json')
  save('apply.json', [edit, edit])
  run(1, 'capture', 'apply', 'scene.json', 'apply.json', 'conflict.json')
  assert.equal(existsSync(join(root, 'conflict.json')), false)
})
const browser = { skip: process.env.LOFT5_BROWSER_TESTS !== '1', timeout: 90000 }
test('Capture round trip via offline trace, local photo review and comparison', browser, async (t) => {
  const { root, run, load, save } = session(t)
  const src = example('rooms.svg')
  const info = run(0, 'capture', 'plan', src, 'result', example('calibration.json'))
  assert.equal(info.rooms, 3)
  assert.equal(info.windows, 2)
  assert.equal(info.doors, 2)
  const result = load(info.plan)
  assert.deepEqual(
    result.rooms.map((r) => r.size),
    [
      [4, 5],
      [4, 2.5],
      [4, 2.5],
    ],
  )
  run(0, 'validate', info.plan)
  assert.equal(run(0, 'walk', info.plan).ok, true)
  run(1, 'capture', 'plan', src, 'result', example('calibration.json'))
  save('unsafe.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
  assert.equal(run(1, 'capture', 'trace', 'unsafe.svg', 'unsafe').ok, false)
  const chrome = await chromium.launch()
  t.after(() => chrome.close())
  const page = await chrome.newPage({ offline: true, viewport: { width: 390, height: 810 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(5000)
  const open = (path) => page.goto(pathToFileURL(join(root, path)).href)
  const download = async (path) => {
    const promise = page.waitForEvent('download')
    await page.click('#save')
    await (await promise).saveAs(join(root, path))
  }
  await open('result/trace.html')
  await page.waitForFunction(() => document.querySelector('#summary').textContent.length)
  await page.click('#clear')
  await page.click('#undo')
  await download('second.json')
  assert.equal(load('second.json').rectangles.length, 3)
  const second = run(0, 'capture', 'plan', src, 'again', 'second.json')
  assert.equal(second.doors, 2)
  const view = run(0, 'capture', 'survey', info.plan, 'survey', '--room', 'study', src)
  assert.deepEqual(view.unknown, ['atrium', 'hall'])
  await open(view.review)
  await page.locator('input[type=checkbox]').check()
  await download('approved.json')
  run(0, 'capture', 'apply', info.plan, 'approved.json', 'approved-plan.json')
  const pair = run(0, 'capture', 'compare', src, src, 'difference')
  assert.equal(pair.rgbMAE, 0)
  await open(pair.review)
  await page.locator('#split').fill('75')
  assert.deepEqual(errors, [])
})
