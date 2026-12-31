import { readFile } from 'node:fs/promises'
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
    assert.equal(await page.getByLabel('Износ ·').count(),1)
    await click('entry')
    const stage = await page.locator('#stage canvas').boundingBox()
    const toScreen = ([x, z]) => {
      const ranges = [0, 1].map((i) => {
        const lo = Math.min(...base.rooms.map((r) => r.at[i]))
        const hi = Math.max(...base.rooms.map((r) => r.at[i] + r.size[i]))
        return [(lo + hi) / 2, hi - lo]
      })
      const k = Math.min((stage.width - 50) / ranges[0][1], (stage.height - 145) / ranges[1][1])
      return [
        stage.x + stage.width / 2 + (x - ranges[0][0]) * k,
        stage.y + stage.height / 2 + 6 + (z - ranges[1][0]) * k,
      ]
    }
    await page.mouse.click(...toScreen(base.objects[0].at))
    assert.deepEqual(await state(), base)
    const [sx, sy] = toScreen(base.spawn.at)
    await page.mouse.move(sx, sy)
    await page.mouse.down()
    await page.mouse.move(sx + 65, sy, { steps: 5 })
    await page.mouse.up()
    assert.equal((await state()).spawn.yaw, 90)
    await click('undo')
    assert.deepEqual(await state(), base)
    if (mobile) await click('library')
    await page.fill('#search', 'алоэ')
    await click('tiles button')
    const furnished = await state()
    assert.equal(furnished.objects.length, base.objects.length + 1)
    await click('undo')
    assert.deepEqual(await state(), base)
    await click('redo')
    assert.deepEqual(await state(), furnished)
    if (mobile) await click('library')
    await page.fill('#search', 'кружка')
    await page.locator('[data-asset="prop.mug"]').click()
    const withMug = await state()
    assert.equal(withMug.props.length, base.props.length + 1)
    assert.equal(withMug.props.at(-1).kind, 'mug')
    if (mobile) await click('details')
    const amount = page.getByLabel('Налито, мл')
    await amount.fill('115')
    await amount.press('Tab')
    const altered = await state()
    assert.equal(altered.props.at(-1).components.LiquidContainer.volumeML, 115)
    if (mobile) await page.locator('#right [data-close]').click()
    await click('undo')
    assert.deepEqual(await state(), withMug)
    await click('redo')
    assert.deepEqual(await state(), altered)
    await click('view')
    await page.waitForSelector('#view.active')
    await click('walk')
    await page.waitForSelector('body.playing #stage canvas')
    await page.waitForFunction(() => document.querySelector('#stats').textContent.endsWith(' FPS'))
    const sound = page.locator('#walkActions button[aria-pressed]')
    await sound.click()
    assert.equal(await sound.getAttribute('aria-pressed'), 'true')
    if (mobile) {
      await page.locator('[data-action=crouch]').tap()
      await page.locator('[data-action=jump]').tap()
    }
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
    if (mobile) await click('library')
    await click('trace')
    await page.locator('dialog #example').click()
    await page.locator('dialog #apply').click()
    await page.locator('dialog').waitFor({ state: 'detached' })
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem('loft5.studio.1')).plan.rooms.length === 3,
    )
    const traced = await state()
    assert.equal(traced.doors.length, 2)
    assert.equal(traced.windows.length, 2)
    if (mobile) await click('details')
    await page.getByLabel('Назначение комнаты').selectOption('office')
    await click('furnish')
    const office = await state()
    assert.ok(office.objects.some((o) => o.asset === 'desk.writer'))
    assert.deepEqual(office.rooms, traced.rooms)
    await click('undo')
    assert.deepEqual(await state(), traced)
    await click('undo')
    assert.deepEqual(await state(), altered)
    if (mobile) await click('details')
    await page.getByLabel('Погода в прогулке').selectOption('rain')
    await page.getByLabel('Время ·').fill('21.5')
    await page.locator('summary').first().click()
    const htmlFile = page.waitForEvent('download')
    await click('player')
    const downloaded = await htmlFile
    const bytes = await readFile(await downloaded.path())
    assert.ok(bytes.length > 1000000)
    assert.ok(!bytes.includes('residence-01'))
    const playerPage = await browser.newPage({
      offline: true,
      isMobile: mobile,
      hasTouch: mobile,
      viewport: page.viewportSize(),
    })
    playerPage.on('pageerror', (e) => errors.push(e.message))
    await playerPage.route('**/*', (r) => r.abort())
    await playerPage.setContent(bytes.toString('utf8'))
    await playerPage.waitForSelector('main canvas')
    await playerPage.locator('aside button').first().click()
    assert.equal(await playerPage.evaluate(() => document.activeElement?.tagName), 'CANVAS')
    await playerPage.close()
    await page.getByLabel('Погода в прогулке').selectOption('clear')
    await page.setInputFiles('#file', { name: 'Walk.html', mimeType: 'text/html', buffer: bytes })
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('loft5.studio.1')).plan.id === undefined)
    const walk = await state()
    assert.equal(walk.objects.length, altered.objects.length)
    assert.equal(walk.props.at(-1).components.LiquidContainer.volumeML, 115)
    const recovered = await page.evaluate(() => JSON.parse(localStorage.getItem('loft5.studio.1')))
    assert.equal(recovered.weather, 'rain')
    assert.equal(recovered.hour, 21.5)
    await page.evaluate(() => localStorage.setItem('loft5.studio.1', '{invalid'))
    await page.reload()
    await page.waitForSelector('#recover', { state: 'attached' })
    assert.equal(await page.evaluate(() => localStorage.getItem('loft5.studio.1')), '{invalid')
    assert.deepEqual(errors, [])
    console.log('Studio passed offline', mobile ? 'touch viewport' : 'desktop')
    await page.close()
  }
} finally {
  await browser.close()
}
