import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs } from 'node:util'
const { values } = parseArgs({
  options: {
    minutes: { type: 'string', default: '2' },
    period: { type: 'string', default: '20' },
    plan: { type: 'string', default: 'examples/residence.json' },
  },
})
const minutes = +values.minutes,
  period = +values.period
if (!(minutes > 0 && minutes <= 90 && period >= 5 && period <= 120))
  throw Error('Choose a duration up to 90 minutes and 5–120 s intervals.')
const config = JSON.parse(await readFile(values.plan, 'utf8'))
const { outputFiles } = await build({
  entryPoints: ['dist/index.js'],
  format: 'iife',
  globalName: 'loft',
  bundle: true,
  write: false,
})
const browser = await chromium.launch({
  args:
    process.env.LOFT5_ANGLE === 'metal'
      ? ['--use-angle=metal', '--enable-gpu']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
let bad = false
try {
  const page = await browser.newPage({
    offline: true,
    viewport: { width: 960, height: 540 },
    serviceWorkers: 'block',
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 200))
  })
  await page.setContent('<!doctype html><style>body{margin:0;height:100dvh}</style>')
  await page.addScriptTag({ content: outputFiles[0].text })
  const cdp = await page.context().newCDPSession(page)
  const summary = await page.evaluate((plan) => {
    const game = (window.game = loft.mount(document.body, plan, {
      quality: 'high',
      storageKey: false,
      controls: false,
      muted: true,
    }))
    const gl = game.renderer.getContext()
    for (const d of game.world.doors) {
      d.open = true
      d.progress = 1
    }
    game.world.update(0)
    window.route = plan.rooms.map((room) => {
      const candidates = []
      for (let i = 1; i < 20; i++)
        for (let j = 1; j < 20; j++) {
          const x = room.at[0] + room.size[0] * i * 0.05,
            z = room.at[1] + room.size[1] * j * 0.05
          if (game.world.clear(x, z)) candidates.push({ x, z, d: Math.hypot(i - 10, j - 10) })
        }
      const p = candidates.sort((a, b) => a.d - b.d)[0]
      if (!p) throw Error('No safe point in ' + room.id)
      return [p.x, p.z]
    })
    return {
      rooms: window.route.length,
      webgl: gl.getParameter(gl.VERSION),
      backend: gl.getParameter(
        gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
      ),
    }
  }, config)
  console.log(JSON.stringify({ minutes, period, ...summary }))
  const start = Date.now(),
    until = start + minutes * 60_000
  const memory = new Map()
  for (let n = 0; Date.now() < until && !errors.length; n++) {
    const t = Date.now()
    const sample = await page.evaluate(async (n) => {
      const g = window.game,
        frame = () => new Promise(requestAnimationFrame)
      const weather = ['clear', 'rain', 'snow'][n % 3]
      const quality = ['high', 'low', 'medium'][n % 3]
      const before = g.renderer.info.render.frame
      g.configure({ quality, weather, hour: [15.5, 21, 7][n % 3] })
      const gl = g.renderer.getContext()
      let peak = 0
      let prev = await frame()
      for (let j = 0; j < route.length; j++) {
        if (!g.poseAt(...route[j], j * 180 - 40, -10)) throw Error('Blocked at zone ' + j)
        for (let i = 0; i < 9; i++) {
          g.look(9, Math.sin(i * 0.4) * 0.5)
          const now = await frame()
          peak = Math.max(peak, now - prev)
          prev = now
        }
      }
      if (!g.poseAt(...route[0], 0, -10)) throw Error('Spawn unreachable')
      for (let i = 0; i < 12; i++) {
        g.look(0, 0)
        await frame()
      }
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR || before === g.renderer.info.render.frame)
        throw Error('Render failed')
      return {
        quality,
        weather,
        draws: g.renderer.info.render.frame,
        peak: Math.round(peak),
        tex: g.stats().textures,
        geo: g.stats().geometries,
        programs: g.renderer.info.programs.length,
      }
    }, n)
    // Compare reachable heap after a full pass. Normal FPS is measured separately.
    await cdp.send('HeapProfiler.collectGarbage')
    const { usedSize } = await cdp.send('Runtime.getHeapUsage')
    const heap = Math.round((usedSize / 1024 / 1024) * 10) / 10
    const k = [sample.tex, sample.geo, sample.programs],
      first = memory.get(sample.quality)
    if (!first && n >= 6) memory.set(sample.quality, k)
    if (first && k.some((x, i) => x > first[i] + 2)) bad = true
    console.log(
      JSON.stringify({ n, seconds: Math.round((Date.now() - start) / 1000), heapMiB: heap, ...sample }),
    )
    await wait(Math.max(0, Math.min(until, t + 1000 * period) - Date.now()))
  }
  const end = await page.evaluate(() => {
    game.dispose()
    return document.querySelectorAll('canvas').length
  })
  if (errors.length || end || bad) throw Error(JSON.stringify({ errors, canvas: end, resourceGrowth: bad }))
  console.log(
    JSON.stringify({ ok: true, elapsedSeconds: Math.round((Date.now() - start) / 1000), canvas: end }),
  )
} finally {
  await browser.close()
}
