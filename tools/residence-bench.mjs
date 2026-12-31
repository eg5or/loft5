import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    root: { type: 'string' },
    entry: { type: 'string' },
    plan: { type: 'string' },
    steps: { type: 'string' },
    sizes: { type: 'string' },
    native: { type: 'boolean' },
    full: { type: 'boolean' },
    weather: { type: 'string' },
  },
})
const root = values.root ? resolve(values.root) : resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entry = values.entry ? resolve(values.entry) : resolve(root, 'dist/index.js')
const plan = JSON.parse(
  await readFile(values.plan ? resolve(values.plan) : resolve(root, 'examples/residence.json'), 'utf8'),
)
const { version } = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'))
const steps = Number(values.steps ?? 16)
if (!Number.isInteger(steps) || steps < 1 || steps > 180) throw Error('Use 1..180 frames per leg')
const sizes = (values.sizes ?? '1920x1080,3840x2160').split(',').map((pair) => {
  const [width, height] = pair.split('x').map(Number)
  if (![width, height].every((n) => Number.isInteger(n) && n >= 200 && n <= 8192))
    throw Error('Invalid viewport')
  return { width, height }
})
const weather = values.weather ?? 'clear'
if (!['clear', 'rain', 'snow'].includes(weather)) throw Error('Use clear, rain or snow')
const keys = [
  [3.39, 4.47, -17, -8.5],
  [3.17, 3.55, -45, -9],
  [3.16, 2.38, -83, -7],
  [3.19, 3.56, -8, -10],
  [4.18, 4.27, 28, -10],
  [5.3, 4.24, 59, -9],
  [6.68, 3.54, 76, -4],
  [8.46, 3.47, 44, -18],
  [6.68, 3.54, -72, -6],
  [5.21, 4.17, -137, -7],
  [5.14, 6.69, -115, -10],
  [4.53, 7.23, -79, -12],
  [3.19, 7.23, -107, -15],
  [4.53, 7.23, 60, -4],
  [5.14, 6.2, 22, -9],
  [5.14, 4.53, 1, -7],
  [3.39, 4.47, -17, -8.5],
]
const bundle = (
  await build({
    entryPoints: [entry],
    bundle: true,
    format: 'iife',
    globalName: 'loft',
    write: false,
    nodePaths: [resolve(root, 'node_modules')],
  })
).outputFiles[0].text
const browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=metal'] })
try {
  for (const viewport of sizes) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1, serviceWorkers: 'block' })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    // Route all requests in-process, even the localhost document. No server
    // or telemetry; a secure context matters to navigator.gpu detection.
    await page.route('**/*', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: 'text/html',
            body: '<!doctype html><style>body{margin:0;height:100vh;overflow:hidden}</style><body></body>',
          })
        : route.abort(),
    )
    await page.goto('http://localhost/')
    await page.addScriptTag({ content: bundle })
    const result = await page.evaluate(
      async ({ plan, steps, keys, native, weather, full }) => {
        const gpu = typeof navigator.gpu !== 'undefined'
        const adapter = gpu ? await navigator.gpu.requestAdapter().catch(() => null) : null
        const app = loft.mount(document.body, plan, {
          quality: 'high',
          portals: !full,
          resolution: native ? 'native' : 'balanced',
          storageKey: false,
          controls: false,
          muted: true,
          hour: 15.5,
          weather,
        })
        const gl = app.renderer.getContext()
        const backend = gl.getExtension('WEBGL_debug_renderer_info')
        const renderer = backend ? gl.getParameter(backend.UNMASKED_RENDERER_WEBGL) : 'unavailable'
        const frame = () => new Promise(requestAnimationFrame)
        const route = []
        for (let leg = 0; leg < keys.length - 1; leg++)
          for (let t = 0; t < steps; t++) {
            const a = t / steps
            route.push(keys[leg].map((v, i) => v + (keys[leg + 1][i] - v) * a))
          }
        const round = (n) => Math.round(n * 100) / 100
        const mean = (a) => round(a.reduce((sum, n) => sum + n, 0) / a.length)
        // Use render.frame to distinguish idle RAF callbacks from real renders.
        async function sweep() {
          const times = [],
            calls = [],
            hidden = [],
            triangles = []
          let prev = await frame(),
            render = app.renderer.info.render.frame
          for (const pose of route) {
            if (!app.poseAt(...pose)) throw Error('Blocked camera at ' + pose)
            app.look(0, 0)
            let now
            do now = await frame()
            while (app.renderer.info.render.frame === render && now - prev < 2500)
            if (render === app.renderer.info.render.frame || gl.isContextLost())
              throw Error('No frame or WebGL context lost')
            render = app.renderer.info.render.frame
            const stats = app.stats()
            hidden.push(stats.hidden ?? 0)
            if (stats.quality !== 'high') throw Error('Unexpected quality switch')
            times.push(now - prev)
            prev = now
            calls.push(stats.calls)
            triangles.push(stats.triangles)
          }
          const { textures, geometries } = app.stats()
          const sorted = times.slice().sort((a, b) => a - b)
          return {
            fps: round((1000 * times.length) / times.reduce((x, y) => x + y, 0)),
            frameP95ms: round(sorted[Math.ceil(0.95 * sorted.length) - 1]),
            meanCalls: mean(calls),
            meanHidden: mean(hidden),
            meanTriangles: Math.round(mean(triangles)),
            textures,
            geometries,
            programs: app.renderer.info.programs?.length,
          }
        }
        try {
          await frame()
          await frame()
          if (native && app.stats().width === undefined)
            app.renderer.setDrawingBufferSize(innerWidth, innerHeight, 1)
          await sweep()
          const first = await sweep()
          const second = await sweep()
          const buffer = [gl.drawingBufferWidth, gl.drawingBufferHeight]
          return { renderer, gpu, adapter: !!adapter, buffer, frames: route.length, first, second }
        } finally {
          app.dispose()
        }
      },
      { plan, steps, keys, native: !!values.native, weather, full: !!values.full },
    )
    await page.close()
    if (errors.length) throw Error(errors[0].slice(0, 1000))
    console.log(
      JSON.stringify({
        version,
        portals: !values.full,
        viewport,
        weather,
        native: !!values.native,
        chromium: browser.version(),
        ...result,
      }),
    )
  }
} finally {
  await browser.close()
}
