import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'

const angle =
  process.env.LOFT5_ANGLE === 'metal'
    ? ['--use-angle=metal', '--enable-gpu']
    : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
const browser = await chromium.launch({ args: angle })
try {
  for (const [file, route] of [
    ['LOFT5', ['atelier', 'apartment', 'studio', 'residence']],
    ['Studio', ['view', 'walk', 'plan']],
  ]) {
    const page = await browser.newPage({ offline: true, viewport: { width: 1140, height: 755 } })
    const errors = [],
      warnings = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 200))
      if (m.type() === 'warning' && /active WebGL|context lost/i.test(m.text()))
        warnings.push(m.text().slice(0, 160))
    })
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('Unexpected request')
    })
    const cdp = await page.context().newCDPSession(page)
    await page.goto(pathToFileURL(resolve('demo-dist/' + file + '.html')).href)
    await page.waitForSelector('#stage canvas')
    await page.waitForTimeout(1400)
    const heap = []
    for (let i = 1; i <= 12; i++) {
      for (const id of route) {
        await page.locator('#' + id).click()
        await page.waitForFunction(() => document.querySelectorAll('#stage canvas').length === 1)
        if (file === 'LOFT5') assert.equal(await page.locator('#error').isHidden(), true)
        else if (id === 'walk') await page.waitForSelector('body.playing')
        else await page.waitForSelector('#' + id + '.active')
        const alive = await page.evaluate(async (id) => {
          for (let n = 0; n < 10; n++) await new Promise((r) => requestAnimationFrame(r))
          const canvas = document.querySelector('#stage canvas')
          if (id === 'plan') return !!canvas.getContext('2d')
          const gl = canvas.getContext('webgl2')
          return gl && !gl.isContextLost() && gl.getError() === gl.NO_ERROR
        }, id)
        assert.ok(alive, id)
      }
      if (i % 4 === 0) {
        await cdp.send('HeapProfiler.collectGarbage')
        const size = await cdp.send('Runtime.getHeapUsage')
        const dom = await cdp.send('Memory.getDOMCounters')
        heap.push({
          pass: i,
          heapMiB: +(size.usedSize / 1048576).toFixed(1),
          listeners: dom.jsEventListeners,
          nodes: dom.nodes,
        })
      }
    }
    console.log(
      JSON.stringify({
        file,
        switches: route.length * 12,
        heap,
        warnings: warnings.length,
        errors: errors.length,
      }),
    )
    assert.deepEqual(errors, [])
    assert.deepEqual(warnings, [])
    assert.ok(heap.at(-1).nodes <= heap[0].nodes + 8, 'Check for retained canvas nodes')
    assert.ok(heap.at(-1).listeners <= heap[0].listeners + 8, 'Check for retained listeners')
    await page.close()
  }
} finally {
  await browser.close()
}
