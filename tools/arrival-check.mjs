import { chromium } from 'playwright'
import { build } from 'esbuild'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'

// Fresh browser contexts, no network. Separate CPU setup and first rAF from active rendering.
const { values } = parseArgs({
  options: {
    repeat: { type: 'string', default: '1' },
    frames: { type: 'string', default: '300' },
    scene: { type: 'string', default: 'examples/residence.json' },
  },
})
const repeat = Number(values.repeat),
  frames = Number(values.frames)
if (
  !Number.isInteger(repeat) ||
  repeat < 1 ||
  repeat > 12 ||
  !Number.isInteger(frames) ||
  frames < 60 ||
  frames > 2400
)
  throw Error('Use 1..12 runs of 60..2400 frames')
const plan = JSON.parse(await readFile(values.scene, 'utf8'))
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
try {
  for (let n = 0; n < repeat; n++)
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        offline: true,
        viewport: mobile ? { width: 390, height: 844 } : { width: 1920, height: 1080 },
        deviceScaleFactor: mobile ? 3 : 1,
        isMobile: mobile,
        hasTouch: mobile,
      })
      try {
        const errors = []
        page.on('pageerror', (err) => errors.push(err.message))
        page.on('request', (req) => {
          if (/^https?:/.test(req.url())) errors.push('Unexpected request')
        })
        await page.setContent(
          '<meta name="viewport" content="width=device-width, initial-scale=1"><main style="position:fixed;inset:0"></main>',
        )
        await page.addScriptTag({ content: outputFiles[0].text })
        const sample = await page.evaluate(
          async ({ plan, frames }) => {
            const host = document.querySelector('main')
            const next = () => new Promise((resolve) => requestAnimationFrame(resolve))
            const t = performance.now()
            const game = loft.mount(host, plan, {
              storageKey: false,
              hour: 15.5,
              quality: 'auto',
              onTarget: () => {},
            })
            const init = Math.round(performance.now() - t)
            const gl = game.renderer.getContext()
            const startTier = game.stats().quality
            let first = 0,
              prev = 0,
              prevSubmit = 0,
              prevFrame = 0,
              yaw = 0,
              minYaw = 0,
              maxYaw = 0,
              misses = 0
            const intervals = [],
              submits = [],
              pauses = []
            try {
              for (let i = 0; i < frames; i++) {
                // Sweeps of up to 280 degrees, with vertical movement, starting on the first frame.
                const target = Math.sin((i * Math.PI) / 44) * 140
                game.look(target - yaw, Math.sin((i * Math.PI) / 48) * 1.5)
                yaw = target
                const stamp = await next(),
                  count = game.renderer.info.render.frame
                if (!first && count) first = Math.round(performance.now() - t)
                if (count === prevFrame) misses++
                else if (prev) intervals.push(stamp - prev)
                if (count !== prevFrame) {
                  const submitted = performance.now()
                  if (prevSubmit) {
                    submits.push(submitted - prevSubmit)
                    if (submitted - prevSubmit > 50.2)
                      pauses.push({ frame: i, ms: Math.round(submitted - prevSubmit) })
                  }
                  prevSubmit = submitted
                  prev = stamp
                }
                prevFrame = count
                const x = game.camera.quaternion.y
                minYaw = Math.min(minYaw, x)
                maxYaw = Math.max(maxYaw, x)
              }
              if (
                !first ||
                !intervals.length ||
                maxYaw - minYaw < 1 ||
                gl.isContextLost() ||
                gl.getError() !== gl.NO_ERROR
              )
                throw Error('Movement or render error')
              const stats = game.stats(),
                sum = intervals.reduce((a, b) => a + b, 0)
              intervals.sort((a, b) => a - b)
              const pct = (p) => Math.round(intervals[Math.floor((intervals.length - 1) * p)] * 10) / 10
              return {
                init,
                first,
                frames,
                misses,
                renderedFPS: +((1000 * intervals.length) / sum).toFixed(1),
                p95: pct(0.95),
                p99: pct(0.99),
                peak: pct(1),
                over50: intervals.filter((x) => x > 50.2).length,
                submitFPS: +((1000 * submits.length) / submits.reduce((a, b) => a + b, 0)).toFixed(1),
                submitMax: Math.round(Math.max(...submits)),
                pauses: pauses.slice(0, 8),
                startTier,
                tier: stats.quality,
                buffer: [stats.width, stats.height],
              }
            } finally {
              game.dispose()
              if (host.childElementCount) throw Error('Canvas left behind')
            }
          },
          { plan, frames },
        )
        assert.deepEqual(errors, [])
        console.log(JSON.stringify({ n, mobile, ...sample }))
      } finally {
        await page.close()
      }
    }
} finally {
  await browser.close()
}
