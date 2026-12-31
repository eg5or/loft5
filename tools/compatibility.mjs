// Install the chosen browser with Playwright first. No remote resources or live HA.
import assert from 'node:assert/strict'
import { chromium, firefox, webkit } from 'playwright'
import { resolve, join } from 'node:path'
import { mkdir } from 'node:fs/promises'
const [name = 'chromium', out] = process.argv.slice(2)
const driver = { chromium, firefox, webkit }[name]
if (!driver || !['chromium', 'firefox', 'webkit'].includes(name))
  throw Error('Use chromium, firefox or webkit')
if (out) await mkdir(resolve(out), { recursive: true })
const browser = await driver.launch(
  name === 'chromium' && process.env.LOFT5_ANGLE ? { args: ['--use-angle=' + process.env.LOFT5_ANGLE] } : {},
)
try {
  for (const mobile of [false, true]) {
    const context = await browser.newContext({
      locale: 'ru-RU',
      viewport: mobile ? { width: 390, height: 824 } : { width: 1240, height: 790 },
      hasTouch: mobile,
      ...(name === 'firefox' ? {} : { isMobile: mobile }),
    })
    const errors = []
    await context.route(/^https?:/, (r) => {
      errors.push('outbound request')
      return r.abort()
    })
    const p = await context.newPage()
    p.setDefaultTimeout(9000)
    p.on('pageerror', (e) => errors.push(e.message))
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 320))
    })
    const capture = async (id) => {
      await p.waitForTimeout(540)
      if (out)
        await p.screenshot({
          path: join(out, name + '-' + id + (mobile ? '-narrow' : '') + '.jpg'),
          quality: 91,
        })
      assert.deepEqual(errors, [], id + ': ' + errors.join(' '))
    }
    const open = async (id) => p.goto(new URL('../demo-dist/' + id + '.html', import.meta.url).href)
    await open('LOFT5')
    await capture('day')
    const assertScene = async () => {
      assert.equal(await p.locator('#stage canvas').count(), 1)
      assert.ok(await p.locator('#error').isHidden())
      assert.ok(
        await p.locator('#stage canvas').evaluate((c) => {
          const gl = c.getContext('webgl2')
          return !!gl && !gl.isContextLost() && gl.drawingBufferWidth > 120
        }),
      )
    }
    await assertScene()
    const click = (selector) => (mobile ? p.locator(selector).tap() : p.locator(selector).click())
    await click('#options')
    await p.getByText('Дождь', { exact: true }).click()
    await p.locator('input').fill('21')
    await click('#options')
    await capture('night')
    await assertScene()
    for (const scene of ['atelier', 'studio', 'apartment', 'residence']) {
      await click('#' + scene)
      await capture(scene)
      await assertScene()
    }
    await click('#language')
    await click('#reset')
    await assertScene()
    await open('Twin')
    await capture('twin')
    assert.equal(await p.locator('#view canvas').count(), 1)
    await click('[data-tab="layers"]')
    await capture('layers')
    await open('Architecture')
    await capture('architecture')
    assert.ok((await p.locator('canvas').count()) > 0)
    await open('Studio')
    await capture('editor')
    console.log(
      JSON.stringify({
        ok: true,
        engine: name,
        version: browser.version(),
        viewport: p.viewportSize(),
        touch: mobile,
      }),
    )
    await context.close()
  }
} finally {
  await browser.close()
}
