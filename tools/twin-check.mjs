import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  args: ['--use-angle=' + (process.env.LOFT5_ANGLE || 'swiftshader'), '--enable-unsafe-swiftshader'],
})
try {
  for (const width of [1340, 390]) {
    const page = await browser.newPage({
      offline: true,
      viewport: { width, height: 840 },
      isMobile: width === 390,
      hasTouch: width === 390,
    })
    const errors = []
    page.setDefaultTimeout(7500)
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message)
    })
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    await page.goto(pathToFileURL(resolve('demo-dist/Twin.html')).href)
    const click = (key) => page.locator(key).click(),
      tab = (key) => click('[data-tab=' + key + ']')
    await page.waitForSelector('#toggle-arco')
    await page.waitForTimeout(500)
    const capture = async (name) => {
      if (process.env.LOFT5_SCREEN)
        await page.screenshot({ path: resolve(process.env.LOFT5_SCREEN, name + width + '.png') })
    }
    await capture('home')
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await click('#toggle-arco')
    assert.equal(await page.getAttribute('#toggle-arco', 'aria-pressed'), 'false')
    await page.fill('#blinds', '0')
    await click('#toggle-robot')
    await tab('layers')
    await page.selectOption('#layer', 'presence')
    assert.equal(await page.locator('#rooms button').count(), 7)
    await capture('layers')
    await page.selectOption('#layer', 'coverage')
    assert.equal(await page.locator('#floor text').count(), 7)
    assert.match(await page.innerText('#rooms'), /50% · R ≈ 2,54 м/)
    assert.match(await page.innerText('#legend'), /Условный радиус/)
    await page.selectOption('#layer', 'utilities')
    const lines = page.locator('#floor polyline[stroke-dasharray]')
    assert.equal(await lines.count(), 0)
    await click('#exampleRoutes')
    assert.match(await page.innerText('#routeNotice'), /вымышлены/)
    assert.equal(await lines.count(), 3)
    const stable = await page.locator('#floor svg').elementHandle()
    await page.waitForTimeout(420)
    assert.equal(await stable.evaluate((el) => el.isConnected), true)
    await stable.dispose()
    await capture('utilities')
    await click('#routes button:first-child')
    assert.equal(await lines.count(), 2)
    assert.equal(await page.getAttribute('#routes button:first-child', 'aria-pressed'), 'false')
    await click('#clearRoutes')
    assert.equal(await lines.count(), 0)
    const fixture = {
      id: 'one',
      kind: 'water',
      label: '<b>Test</b>',
      source: 'Fixture',
      measured: true,
      precision: 0.02,
      depth: 0.1,
      points: [
        [1, 1],
        [1, 2],
      ],
    }
    const load = (route) =>
      page.setInputFiles('#routeFile', {
        name: 'test.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({ version: 1, units: 'm', planId: 'residence-01', routes: [route] }),
        ),
      })
    await load(fixture)
    await page.waitForSelector('#routes button')
    assert.equal(await lines.count(), 1)
    assert.match(await page.innerText('#routes'), /<b>Test<\/b>/)
    assert.match(await page.innerText('#routes'), /±0,02 м · Fixture/)
    assert.equal(await page.locator('#routes b').count(), 0)
    assert.ok(
      await page.evaluate(
        () => document.querySelector('aside').scrollWidth <= document.querySelector('aside').clientWidth,
      ),
    )
    // A later click must supersede an earlier file whose asynchronous read has not finished.
    await page.evaluate(() => {
      const read = File.prototype.text
      File.prototype.text = async function () {
        File.prototype.text = read
        const src = await read.call(this)
        await new Promise((resolve) => {
          window.finishRead = resolve
        })
        return src
      }
    })
    await load(fixture)
    await page.waitForFunction(() => !!window.finishRead)
    await click('#exampleRoutes')
    await page.evaluate(() => window.finishRead())
    await page.waitForTimeout(200)
    assert.equal(await lines.count(), 3)
    await load({ ...fixture, measured: false })
    await page.waitForSelector('#warning')
    assert.equal(await lines.count(), 0)
    await page.selectOption('#layer', 'presence')
    assert.equal(await page.locator('#rooms button:visible').count(), 7)
    await tab('journal')
    await page.fill('#time', '0')
    assert.equal(await page.textContent('#mode'), 'Повтор')
    await click('#resume')
    await tab('rules')
    await click('#run')
    assert.equal(await page.locator('#results p').count(), 6)
    assert.doesNotMatch(await page.innerText('#results'), /✗/)
    await click('#source')
    await click('#remote')
    await click('#allow')
    await click('#testCmd')
    await click('[value=send]')
    await page.waitForFunction(() => document.querySelector('#warning').textContent === 'Макет обновлён')
    await click('#source')
    await tab('controls')
    assert.equal(await page.getAttribute('#toggle-arco', 'aria-pressed'), 'false')
    await page.waitForFunction(() => document.querySelector('#opened').textContent === '0%', null, {
      timeout: 16000,
    })
    await capture('closed')
    assert.deepEqual(errors, [])
    await page.close()
    console.log(width, 'ok')
  }
} finally {
  await browser.close()
}
