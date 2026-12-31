import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      offline: true,
      viewport: mobile ? { width: 390, height: 824 } : { width: 1280, height: 840 },
      hasTouch: mobile,
      isMobile: mobile,
      locale: 'ru-RU',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (request) => {
      if (/^https?:/.test(request.url())) errors.push('Unexpected network request')
    })
    await page.goto(new URL('../demo-dist/Studio.html', import.meta.url).href)
    const panel = page.locator('#haBindings')
    const entity = panel.locator('#haEntity')
    const button = (name) => page.getByRole('button', { name, exact: true })
    const download = async (target) => {
      const file = page.waitForEvent('download')
      await target.click()
      return readFile(await (await file).path(), 'utf8')
    }
    const add = async (asset) => {
      if (mobile) {
        if (await page.locator('#right').isVisible()) await page.locator('#right [data-close]').click()
        await page.locator('#library').click()
      }
      await page.locator('[data-asset="' + asset + '"]').click()
      if (mobile) await page.locator('#details').click()
      if ((await panel.getAttribute('open')) === null) await panel.locator('summary').click()
      assert.equal(await entity.inputValue(), '')
    }
    const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('loft5.studio.1')))
    const attach = async (value) => {
      await entity.fill(value)
      await button('Привязать').click()
    }
    const list = async () => JSON.parse(await download(button('Скачать привязки')))
    const first = 'light.private_fixture_731'
    const second = 'light.private_fixture_732'
    assert.equal(await panel.count(), 0)
    await add('light.desk')
    const base = await state()
    await attach('switch.wrong')
    assert.equal(await entity.getAttribute('aria-invalid'), 'true')
    assert.equal(await button('Скачать привязки').count(), 0)
    await attach('light.to_replace')
    await entity.fill(first)
    await entity.press('Enter')
    assert.deepEqual(await state(), base)
    await page.getByLabel('Свет в симуляции').click()
    await page.locator('#undo').click()
    assert.equal(await entity.inputValue(), first)
    await add('light.paper')
    const secondId = (await state()).active
    await attach(first)
    assert.match(await panel.locator('#haStatus').innerText(), /уже привязана/)
    await attach(second)
    const one = { id: base.active, entityId: first, control: false }
    assert.deepEqual(await list(), {
      bindings: [one, { id: secondId, entityId: second, control: false }],
    })
    await page.getByText('Прогулка в одном файле', { exact: true }).click()
    const html = await download(page.locator('#player'))
    const json = await download(page.locator('#export'))
    assert.ok(html.length > 1000000)
    const storage = await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    for (const text of [html, json, storage]) {
      assert.ok(!text.includes(first) && !text.includes(second))
      assert.ok(!text.includes('"entityId"'))
    }
    await button('Отвязать').click()
    assert.equal(await entity.inputValue(), '')
    assert.deepEqual(await list(), { bindings: [one] })
    await attach(second)
    await button('Удалить предмет').click()
    await page.locator('#undo').click()
    assert.deepEqual(await list(), { bindings: [one] })
    await page.locator('#file').setInputFiles({
      name: 'reimport.json',
      mimeType: 'application/json',
      buffer: Buffer.from(json),
    })
    await panel.waitFor({ state: 'detached' })
    await add('appliance.speaker')
    await attach('media_player.private_fixture_733')
    assert.equal((await list()).bindings.length, 1)
    await add('appliance.fan')
    await attach('fan.private_fixture_734')
    page.once('dialog', (dialog) => dialog.accept())
    await button('Удалить все привязки').click()
    assert.equal(await entity.inputValue(), '')
    assert.equal(await button('Скачать привязки').count(), 0)
    await attach('switch.private_fixture_735')
    assert.equal((await list()).bindings.length, 1)
    await page.reload()
    if (mobile) await page.locator('#details').click()
    await panel.locator('summary').click()
    assert.equal(await entity.inputValue(), '')
    assert.equal(await button('Скачать привязки').count(), 0)
    assert.deepEqual(errors, [])
    await page.close()
    console.log('Studio private bindings passed offline', mobile ? 'touch viewport' : 'desktop')
  }
} finally {
  await browser.close()
}
