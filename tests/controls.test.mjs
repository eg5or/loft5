import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'

test(
  'denied pointer lock still lets a focused click grab a mug and carry it up to a closed door or wall',
  { skip: process.env.LOFT5_BROWSER_TESTS !== '1' },
  async (t) => {
    const plan = JSON.parse(await readFile(new URL('../examples/apartment.json', import.meta.url)))
    const bundle = await build({
      stdin: {
        contents: "export {mount} from './src/index.ts'; export {Box3} from 'three'",
        resolveDir: fileURLToPath(new URL('../', import.meta.url)),
      },
      bundle: true,
      globalName: 'loft',
      write: false,
    })
    const browser = await chromium.launch()
    t.after(() => browser.close())
    const page = await browser.newPage({
      offline: true,
      reducedMotion: 'reduce',
      viewport: { width: 640, height: 360 },
    })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setContent('<style>body{margin:0;height:100vh}</style><body></body>')
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await page.evaluate((plan) => {
      window.app = loft.mount(document.body, plan, { quality: 'low', storageKey: false })
      app.renderer.domElement.requestPointerLock = () => Promise.reject(new Error('Denied'))
      app.poseAt(-0.77, 3.54, 0, -44.6)
    }, plan)

    await page.mouse.click(320, 180)
    assert.equal(await page.evaluate(() => app.world.player.held), null)
    await page.mouse.click(320, 180)
    assert.equal(await page.evaluate(() => app.world.player.held?.id), 'clay-cup')

    // East (+X) from the lounge. Test the rendered mesh, since the stored
    // physics position still refers to the table while the mug is held.
    for (const [z, face] of [
      [3.06, 2.972],
      [4.04, 2.96],
    ]) {
      assert.ok(await page.evaluate((z) => app.poseAt(2.2, z, 90, -10), z))
      await page.keyboard.down('w')
      await page.waitForFunction(() => app.world.position.x > 2.66, null, { timeout: 5000 })
      await page.keyboard.up('w')
      const [eye, near, far] = await page.evaluate(() => {
        const mug = app.scene.children.find((n) => n.userData.loftId === 'clay-cup')
        const bounds = new loft.Box3().setFromObject(mug, true)
        return [app.camera.position.x, bounds.min.x, bounds.max.x]
      })
      assert.ok(near > eye && far <= face, JSON.stringify({ z, eye, near, far, face }))
    }
    for (const key of ['Control', 'c']) {
      await page.keyboard.down(key)
      await page.waitForFunction(() => app.world.player.crouch > 0.8, null, { timeout: 3000 })
      await page.keyboard.up(key)
      await page.waitForFunction(() => app.world.player.crouch < 0.1, null, { timeout: 3000 })
    }
    const result = await page.evaluate(async (data) => {
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;inset:0;width:180px;height:120px'
      document.body.append(host)
      const other = loft.mount(host, data, { storageKey: false, quality: 'low', controls: false })
      const frame = () => new Promise((r) => requestAnimationFrame(r))
      await frame()
      await frame()
      const gl = app.renderer.getContext()
      const supported = !!gl.getExtension('WEBGL_lose_context')
      app.dispose()
      app.dispose()
      const live = other.renderer.getContext()
      const before = other.renderer.info.render.frame
      for (let i = 0; i < 4; i++) {
        other.look(5, 0)
        await frame()
      }
      const running =
        !live.isContextLost() &&
        live.getError() === live.NO_ERROR &&
        other.renderer.info.render.frame > before
      other.dispose()
      return { closed: !app.renderer.domElement.isConnected && (!supported || gl.isContextLost()), running }
    }, plan)
    assert.deepEqual(result, { closed: true, running: true })
    assert.deepEqual(errors, [])
  },
)
