// Isolated real-player probe. The supplied plan never leaves this process.
import { readFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const root = fileURLToPath(new URL('../', import.meta.url))
const origin = 'https://loft5.invalid'

export async function probePalette(scene, folder, quality = 'high', runs = 1) {
  const plan = JSON.parse(await readFile(scene, 'utf8'))
  const bytes = await readFile(join(folder, 'finishes.l5f'))
  const bundle = await build({
    stdin: {
      contents:
        "export {mount} from './dist/runtime.js';export {preloadFinishes} from './dist/pack-finishes.js'",
      resolveDir: root,
    },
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
    const results = []
    for (let i = 0; i < runs; i++) {
      // Fresh JS realms for each cold route so generation cannot consume a
      // previous palette or the procedural in-tab cache. Alternate route order.
      const order = i % 2 ? ['pack', 'procedural'] : ['procedural', 'pack']
      for (const mode of order) {
        const errors = []
        const page = await browser.newPage({
          offline: true,
          viewport: { width: 720, height: 405 },
          serviceWorkers: 'block',
        })
        page.on('pageerror', (err) => errors.push(err.message))
        page.on('console', (msg) => {
          if (msg.type() === 'error') errors.push(msg.text())
        })
        await page.route('**/*', (route) => {
          const href = route.request().url()
          if (href === origin + '/')
            return route.fulfill({
              contentType: 'text/html',
              body: '<!doctype html><style>body{margin:0;height:100vh;overflow:hidden}</style><body></body>',
            })
          if (href === origin + '/palette/finishes.l5f')
            return route.fulfill({ contentType: 'application/octet-stream', body: bytes })
          return route.abort()
        })
        await page.goto(origin)
        await page.addScriptTag({ content: bundle.outputFiles[0].text })
        const active = await page.evaluate(
          async ({ plan, quality, mode }) => {
            // Submit occurs at the first animation frame. A separate readback
            // below waits for WebGL. Neither time includes the network.
            const t = performance.now()
            const finishPack =
              mode === 'pack'
                ? await loft.preloadFinishes('/palette/', {
                    onError: (e) => {
                      throw e
                    },
                  })
                : undefined
            const ready = performance.now()
            const app = loft.mount(document.body, plan, {
              quality,
              finishPack,
              controls: false,
              storageKey: false,
            })
            const start = performance.now()
            await new Promise(requestAnimationFrame)
            const submitted = performance.now()
            const gl = app.renderer.getContext()
            const rgba = new Uint8Array(gl.drawingBufferHeight * gl.drawingBufferWidth * 4)
            gl.readPixels(
              0,
              0,
              gl.drawingBufferWidth,
              gl.drawingBufferHeight,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              rgba,
            )
            const readback = performance.now()
            if (gl.getError() !== gl.NO_ERROR || !app.stats().triangles) throw Error('No first frame')
            const maps = new Set()
            app.scene.traverse((node) => {
              const material = node.material
              if (material?.customProgramCacheKey?.() !== 'loft5/surface') return
              const shader = { uniforms: {}, vertexShader: '', fragmentShader: '' }
              material.onBeforeCompile(shader)
              const detail = shader.uniforms.loftDetail?.value
              if (detail) maps.add(detail)
            })
            const stats = app.stats()
            const gpu = gl.getExtension('WEBGL_debug_renderer_info')
            const backend = gpu ? gl.getParameter(gpu.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
            app.dispose()
            const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', rgba))
            const quant = (value) => Math.round(value * 10) / 10
            return {
              backend,
              mode,
              quality,
              width: stats.width,
              height: stats.height,
              triangles: stats.triangles,
              maps: maps.size,
              fromPack: [...maps].filter((m) => m.userData.source === 'pack').length,
              preloadMs: quant(ready - t),
              mountMs: quant(start - ready),
              submitMs: quant(submitted - ready),
              readbackMs: quant(readback - ready),
              hash: [...hash].map((b) => b.toString(16).padStart(2, '0')).join(''),
            }
          },
          { plan, quality, mode },
        )
        if (errors.length) throw Error(errors.join('\n'))
        await page.close()
        results.push(active)
      }
    }
    return results
  } finally {
    await browser.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [scene, folder, quality = 'high', runs = '3'] = process.argv.slice(2)
  if (!scene || !folder || !['low', 'medium', 'high'].includes(quality) || !/^[1-9]$/.test(runs))
    throw Error('Usage: node tools/pack-start.mjs PLAN.json PALETTE_DIR [high|medium|low] [1..9]')
  for (const sample of await probePalette(scene, folder, quality, Number(runs)))
    console.log(JSON.stringify(sample))
}
