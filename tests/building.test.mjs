import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { fileURLToPath } from 'node:url'
import { Building } from '../dist/building.js'
import { compile } from '../dist/world.js'

function floor() {
  return {
    id: 'shared-plan',
    version: 1,
    units: 'm',
    height: 2.9,
    rooms: [{ id: 'room', at: [0, 0], size: [5, 5] }],
    doors: [],
    spawn: { at: [3, 3], yaw: 18 },
    objects: [{ id: 'light', type: 'lamp', at: [4, 4], size: [0.35, 1.52, 0.35], on: false }],
  }
}
function graph(second = floor()) {
  return {
    id: 'sample',
    floors: [
      {
        id: 'five',
        plan: floor(),
        entries: { hall: { at: [1, 2], yaw: 90 } },
        exits: [{ id: 'down', kind: 'lift', at: [1.6, 2], to: { floor: 'four', entry: 'hall' } }],
      },
      {
        id: 'four',
        plan: second,
        entries: { hall: { at: [2, 1], yaw: 30, pitch: -12 } },
        exits: [{ id: 'up', kind: 'stairs', at: [2, 1], to: { floor: 'five', entry: 'hall' } }],
      },
    ],
  }
}
function harness(plan = graph(), other = {}) {
  const events = [],
    instances = []
  const mountFloor = (_, data, options) => {
    const world = compile(data)
    const app = {
      key: options.storageKey,
      world,
      poseAt(x, z, yaw, pitch) {
        if (!world.clear(x, z)) return false
        Object.assign(world.position, { x, z })
        this.heading = [yaw, pitch]
        return true
      },
      canTravel() {
        return !this.animating
      },
      dispose() {
        this.count = (this.count ?? 0) + 1
        events.push('dispose')
      },
    }
    instances.push(app)
    return app
  }
  const building = new Building({}, plan, { mountFloor, onChange: (_, id) => events.push(id), ...other })
  return { building, events, instances, mountFloor }
}

test('directed graph rejects dangling links, self links, duplicate exits and invalid anchors', () => {
  const bad = [
    (g) => (g.floors[0].exits[0].to.entry = 'none'),
    (g) => (g.floors[0].exits[0].to.floor = 'five'),
    (g) => g.floors[0].exits.push(g.floors[0].exits[0]),
    (g) => (g.floors[0].entries.hall.at[0] = NaN),
    (g) => (g.floors[0].exits[0].radius = 100),
    (g) => (g.floors[0].exits[0].to.entry = 'constructor'),
  ]
  for (const mutate of bad) {
    const g = graph()
    mutate(g)
    assert.throws(() => harness(g), /graph/)
  }
})

test('entry and storage are per floor even when plans share an ID', async () => {
  const g = graph()
  const { building: b, events, instances } = harness(g)
  g.floors[1].entries.hall.at = [4, 4]
  assert.equal(await b.start('five', 'hall'), true)
  assert.equal(await b.start('four', 'hall'), false)
  const exits = b.nearby()
  assert.deepEqual(
    exits.map((e) => e.id),
    ['down'],
  )
  exits[0].to.floor = 'other'
  assert.equal(await b.go('up'), false)
  assert.equal(await b.go('down'), true)
  assert.equal(b.floor, 'four')
  assert.deepEqual(b.app.world.position, { x: 2, z: 1 })
  assert.deepEqual(b.app.heading, [30, -12])
  assert.deepEqual(events, ['five', 'dispose', 'four'])
  assert.notEqual(instances[0].key, instances[1].key)
  assert.equal(await b.go('up'), true)
  assert.equal(b.app.key, instances[0].key)
  b.dispose()
  b.dispose()
  assert.deepEqual(
    instances.map((i) => i.count),
    [1, 1, 1],
  )
  assert.equal(await b.start('five', 'hall'), false)
})

test('a short distance through a closed door does not permit a transfer, an open door does', async () => {
  const g = graph()
  Object.assign(g.floors[0].plan, {
    rooms: [
      { id: 'w', at: [0, 0], size: [2, 5] },
      { id: 'e', at: [2, 0], size: [3, 5] },
    ],
    doors: [{ id: 'opening', at: [2, 2], width: 1, between: ['w', 'e'] }],
  })
  g.floors[0].entries.hall.at = [1.6, 2]
  g.floors[0].exits[0].at = [2.45, 2]
  const { building: b } = harness(g)
  await b.start('five', 'hall')
  assert.equal(await b.go('down'), false)
  assert.equal(b.reason, 'unreachable')
  const w = b.app.world
  w.toggle('opening')
  assert.equal(await b.go('down'), false)
  assert.equal(b.reason, 'busy')
  w.update(1)
  assert.equal(await b.go('down'), true)
})

test('no travel while held, seated, mid jump, in an interaction, or blocked by a host animation', async () => {
  let clear = false
  const { building: b } = harness(graph(), { canLeave: () => clear })
  await b.start('five', 'hall')
  assert.equal(await b.go('down'), false)
  clear = true
  const p = b.app.world.player
  for (const [name, value] of [
    ['held', {}],
    ['seat', 'sofa'],
    ['grounded', false],
    ['crouch', 0.4],
  ]) {
    const original = p[name]
    p[name] = value
    assert.deepEqual(b.nearby(), [])
    assert.equal(await b.go('down'), false)
    p[name] = original
  }
  b.app.animating = true
  assert.equal(await b.go('down'), false)
  b.app.animating = false
  assert.equal(await b.go('down'), true)
})

test('failed fetch, invalid entry and failed renderer leave the previous scene usable', async () => {
  let mode = 'load'
  const g = graph(async () => {
    if (mode === 'load') throw Error('private')
    const p = floor()
    if (mode === 'invalid') p.objects[0].at = [2, 1]
    return p
  })
  const { mountFloor, instances } = harness()
  const b = new Building({}, g, {
    storageKey: false,
    mountFloor(...args) {
      if (mode === 'throw') throw Error('renderer')
      const app = mountFloor(...args)
      if (mode === 'pose') app.poseAt = () => false
      if (mode === 'restored') app.world.relocate('light', 2, 1)
      return app
    },
  })
  await b.start('five', 'hall')
  const first = b.app
  assert.equal(first.key, false)
  for (mode of ['load', 'invalid', 'throw', 'pose', 'restored']) {
    assert.equal(await b.go('down'), false, mode)
    assert.equal(b.app, first)
    assert.equal(first.count, undefined)
    assert.equal(b.loading, false)
  }
  assert.equal(instances.length, 3)
  assert.equal(instances[1].count, 1)
  assert.equal(instances[2].count, 1)
  mode = 'ok'
  assert.equal(await b.go('down'), true)
  assert.equal(first.count, 1)
})

test('late loads can be cancelled even if the loader ignores AbortSignal, and recheck position before swap', async () => {
  const pending = []
  const { building: b, instances } = harness(
    graph((signal) => new Promise((resolve) => pending.push({ resolve, signal }))),
  )
  await b.start('five', 'hall')
  const first = b.go('down')
  assert.equal(b.loading, true)
  assert.equal(await b.go('down'), false)
  b.cancel()
  assert.equal(pending[0].signal.aborted, true)
  assert.equal(await first, false)
  const second = b.go('down')
  b.app.world.position.x = 3.5
  pending[1].resolve(floor())
  assert.equal(await second, false)
  assert.equal(b.reason, 'unreachable')
  b.app.world.position.x = 1
  const third = b.go('down')
  pending[0].resolve(floor())
  pending[2].resolve(floor())
  assert.equal(await third, true)
  assert.equal(instances.length, 2)
  await b.go('up')
  const fourth = b.go('down')
  b.dispose()
  pending[3].resolve(floor())
  assert.equal(await fourth, false)
  assert.equal(instances.length, 3)
  assert.equal(b.app, undefined)
})

test(
  'two actual WebGL floors preserve only their own lights and release the old context',
  { skip: process.env.LOFT5_BROWSER_TESTS !== '1' },
  async (t) => {
    const result = await build({
      entryPoints: [fileURLToPath(new URL('../src/building.ts', import.meta.url))],
      bundle: true,
      globalName: 'engine',
      write: false,
    })
    const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 420, height: 280 }, offline: true })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<style>body{height:100vh;margin:0}</style><body></body>',
      }),
    )
    await page.goto('http://building.invalid/')
    await page.addScriptTag({ content: result.outputFiles[0].text })
    const report = await page.evaluate(async (g) => {
      const b = new engine.Building(document.body, g, { quality: 'low' })
      const step = () => new Promise((resolve) => requestAnimationFrame(resolve))
      const checks = []
      checks.push(await b.start('five', 'hall'))
      await step()
      b.app.world.toggle('light')
      const gl = b.app.renderer.getContext()
      const ext = gl.getExtension('WEBGL_lose_context')
      checks.push(await b.go('down'), !ext || gl.isContextLost(), b.app.world.lamps.get('light') === false)
      await step()
      checks.push(
        document.querySelectorAll('canvas').length === 1,
        await b.go('up'),
        b.app.world.lamps.get('light') === true,
      )
      b.dispose()
      checks.push(document.querySelectorAll('canvas').length === 0)
      return checks
    }, graph())
    assert.deepEqual(errors, [])
    assert.ok(report.every(Boolean), JSON.stringify(report))
  },
)

test('cleanup after a throwing host renderer discards only the newly added canvas', async () => {
  const prior = { tagName: 'CANVAS', remove: () => assert.fail('wrong canvas') }
  const stage = { children: [prior] }
  let released = false
  const { mountFloor } = harness()
  let throwing = false
  const b = new Building(stage, graph(), {
    mountFloor(...args) {
      if (!throwing) return mountFloor(...args)
      stage.children.push({
        tagName: 'CANVAS',
        remove() {
          stage.children.pop()
        },
        getContext: () => ({
          getExtension: () => ({
            loseContext: () => {
              released = true
            },
          }),
        }),
      })
      throw Error('failed startup')
    },
  })
  await b.start('five', 'hall')
  throwing = true
  assert.equal(await b.go('down'), false)
  assert.equal(b.reason, 'mount')
  assert.equal(b.floor, 'five')
  assert.equal(released, true)
  assert.deepEqual(stage.children, [prior])
})
