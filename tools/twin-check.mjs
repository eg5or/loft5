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
