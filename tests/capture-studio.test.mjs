import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { sniff } from '../bin/capture-image.mjs'
import { validate } from '../dist/index.js'
import { walk } from '../bin/walk.mjs'

test('image headers are checked before browser decode', () => {
  const header = Buffer.alloc(24)
  header.set([137, 80, 78, 71, 13, 10, 26, 10])
  header.set(Buffer.from('IHDR'), 12)
  header.writeUInt32BE(900, 16)
  header.writeUInt32BE(600, 20)
  assert.equal(sniff(header), 'image/png')
  header.writeUInt32BE(50000, 16)
  assert.throws(() => sniff(header), /Размер/)
  const webp = Buffer.alloc(30)
  webp.set(Buffer.from('RIFF0000WEBPVP8X'))
  webp.writeUIntLE(7999, 24, 3)
  webp.writeUIntLE(3999, 27, 3)
  assert.equal(sniff(webp), 'image/webp')
  webp.writeUIntLE(4000, 27, 3)
  assert.throws(() => sniff(webp), /Размер/)
  assert.throws(() => sniff(new Uint8Array(64)), /PNG/)
})

const browserOnly = { skip: process.env.LOFT5_BROWSER_TESTS !== '1', timeout: 45000 }
const sample = fileURLToPath(new URL('../examples/capture/rooms.svg', import.meta.url))
async function setup(t, width) {
  const module = await build({
    stdin: {
      contents: "export {openTrace} from './examples/studio-trace.mjs'",
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    write: false,
    globalName: 'loft',
  })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width, height: 820 }, hasTouch: true })
  const errors = []
  page.setDefaultTimeout(4500)
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (route) => {
    if (!route.request().url().startsWith('blob:')) errors.push('Unexpected request')
    return route.abort()
  })
  await page.setContent('<!doctype html><body></body>')
  await page.addScriptTag({ content: module.outputFiles[0].text })
  await page.evaluate(async () => {
    window.dialog = await loft.openTrace(null, (p) => {
      window.out = p
    })
  })
  const field = (s) => page.locator(s)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const pos = async (x, y) => {
    const b = await field('canvas').boundingBox()
    return [b.x + (x * b.width) / 900, b.y + (y * b.height) / 600]
  }
  async function drag(from, to) {
    await page.mouse.move(...(await pos(...from)))
    await page.mouse.down()
    await page.mouse.move(...(await pos(...to)), { steps: 6 })
    await page.mouse.up()
  }
  async function tap(x, y) {
    await page.touchscreen.tap(...(await pos(x, y)))
  }
  async function apply() {
    await field('#apply').click()
    await field('dialog').waitFor({ state: 'detached' })
    const plan = await page.evaluate(() => window.out)
    assert.deepEqual(errors, [])
    assert.equal(plan.style, 'residence')
    assert.deepEqual(validate(plan), [])
    assert.equal((await walk(plan)).ok, true)
    return plan
  }
  return { page, field, button, drag, tap, apply }
}

test(
  'Studio traces a local image, sets a measured scale, exports and opens a walkable plan',
  browserOnly,
  async (t) => {
    const { field, drag, apply, page } = await setup(t, 1240)
    await field('#source').setInputFiles(sample)
    await field('canvas').waitFor()
    assert.equal(await field('#apply').isDisabled(), true)
    await field('#meters').fill('8')
    await field('#height').fill('2.85')
    await drag([50, 550], [850, 550])
    assert.equal(await field('#area').textContent(), '40 м²')
    const download = page.waitForEvent('download')
    await field('#save').click()
    const file = await download
    assert.equal(file.suggestedFilename(), 'plan.json')
    const plan = await apply()
    assert.equal(plan.rooms.length, 3)
    assert.equal(plan.doors.length, 2)
    assert.equal(plan.windows.length, 2)
    assert.equal(plan.height, 2.85)
    assert.ok(!JSON.stringify(plan).includes('rooms.svg'))
  },
)

test(
  'Studio mobile manual trace, snap, door, window, undo and rejection of external references',
  browserOnly,
  async (t) => {
    const { field, button, tap, apply } = await setup(t, 390)
    const unsafe =
      '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><image href="https://invalid.invalid/a.png"/></svg>'
    await field('#source').setInputFiles({
      name: 'invalid.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from(unsafe),
    })
    await field('#notice')
      .getByText(/Внешние ссылки/)
      .waitFor()
    await field('#example').tap()
    await field('#clear').tap()
    await tap(50, 50)
    await tap(450, 550)
    await tap(456, 50)
    await tap(850, 550)
    assert.equal(await field('#apply').isDisabled(), true)
    assert.match(await field('#status').textContent(), /проход/)
    await button('Дверь').tap()
    await tap(450, 200)
    await button('Окно').tap()
    await tap(450, 415)
    assert.equal(await field('#apply').isDisabled(), true)
    await field('#undo').tap()
    await tap(50, 300)
    assert.equal(await field('#apply').isEnabled(), true)
    const plan = await apply()
    assert.equal(plan.rooms.length, 2)
    assert.equal(plan.doors[0].width, 0.9)
    assert.equal(plan.windows[0].width, 1.4)
  },
)
