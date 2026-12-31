import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const browser = await chromium.launch({
  args:
    process.env.LOFT5_ANGLE === 'metal'
      ? ['--use-angle=metal', '--enable-gpu']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      offline: true,
      viewport: mobile ? { width: 390, height: 824 } : { width: 1280, height: 840 },
      isMobile: mobile,
      hasTouch: mobile,
      locale: 'ru-RU',
    })
    const errors = []
    page.setDefaultTimeout(30000)
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (e) => {
      if (e.type() === 'error') errors.push(e.text().slice(0, 200))
    })
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    await page.goto(pathToFileURL(resolve('demo-dist/Studio.html')).href)
    const click = (k) => page.locator('#' + k).click()
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('loft5.studio.1')).plan)
    const base = await state()
    if (mobile) await click('library')
    await page.fill('#search', 'алоэ')
    await click('tiles button')
    const altered = await state()
    assert.equal(altered.objects.length, base.objects.length + 1)
    await click('undo')
    assert.deepEqual(await state(), base)
    await click('redo')
    assert.deepEqual(await state(), altered)
    await click('view')
    await page.waitForSelector('#view.active')
    await click('walk')
    await page.waitForSelector('body.playing #stage canvas')
    await page.waitForFunction(() => document.querySelector('#stats').textContent.endsWith(' FPS'))
    await click('walk')
    await page.reload()
    assert.deepEqual(await state(), altered)
    const loaded = page.waitForEvent('download')
    await click('export')
    const file = await loaded
    await page.setInputFiles('#file', resolve('examples/courtyard.json'))
    await page.waitForFunction(
      (id) => JSON.parse(localStorage.getItem('loft5.studio.1')).plan.id !== id,
      base.id,
    )
    await page.setInputFiles('#file', await file.path())
    await page.waitForFunction(
      (id) => JSON.parse(localStorage.getItem('loft5.studio.1')).plan.id === id,
      base.id,
    )
    assert.deepEqual(await state(), altered)
    assert.deepEqual(errors, [])
    console.log('Studio passed offline', mobile ? 'touch viewport' : 'desktop')
    await page.close()
  }
} finally {
  await browser.close()
}
