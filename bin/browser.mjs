import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright'
import { walk } from './walk.mjs'

const viewport = { width: 960, height: 540 }
const script = new URL('../dist/diagnostics.js', import.meta.url)

// Playwright pages keep focus even in the background. A separate CDP target
// lets Chromium emit its native visibility, freeze and resume events. The
// connection uses Playwright's local pipe, with no debugging port or server.
async function openTarget(browser) {
  const cdp = await browser.newBrowserCDPSession()
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId })
  let sequence = 0
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => fail(Error('Chromium timeout during ' + method)), 90000)
      function clear() {
        clearTimeout(timer)
        cdp.off('Target.receivedMessageFromTarget', receive)
      }
      function fail(error) {
        clear()
        reject(error)
      }
      function receive(event) {
        if (event.sessionId !== sessionId) return
        const response = JSON.parse(event.message)
        if (response.id !== id) return
        clear()
        if (response.error) reject(Error(response.error.message))
        else resolve(response.result)
      }
      cdp.on('Target.receivedMessageFromTarget', receive)
      const message = JSON.stringify({ id, method, params })
      cdp.send('Target.sendMessageToTarget', { sessionId, message }).catch(fail)
    })
  }
  await send('Network.enable')
  await send('Network.setBlockedURLs', { urls: ['*'] })
  await send('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 1, mobile: false })
  const bundle = await readFile(script, 'utf8')
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression: bundle + '\n;window' })
  if (exceptionDetails) throw Error('Cannot start diagnostic renderer')
  // Only trusted callbacks from this module are executable. Project data
  // goes over the protocol as values, never as JavaScript or a file URL.
  async function evaluate(callback, value) {
    const reply = await send('Runtime.callFunctionOn', {
      objectId: result.objectId,
      functionDeclaration: callback.toString(),
      returnByValue: true,
      awaitPromise: true,
      arguments: value === undefined ? [] : [{ value }],
    })
    if (reply.exceptionDetails)
      throw Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text)
    return reply.result.value
  }
  return { send, evaluate }
}

async function withScene(plan, callback) {
  const args = ['--enable-precise-memory-info']
  if (process.platform === 'darwin' && process.env.LOFT5_ANGLE === 'metal')
    args.push('--use-angle=metal', '--enable-gpu')
  const browser = await chromium.launch({ args })
  try {
    const page = await openTarget(browser)
    await page.evaluate((data) => window.startDiagnostics(data), plan)
    try {
      return await callback(page)
    } finally {
      await page.evaluate(() => window.diagnostics.dispose())
    }
  } finally {
    await browser.close()
  }
}

async function shot(page, pose) {
  const stats = await page.evaluate((view) => window.diagnostics.view(view), pose)
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  return { stats, png: Buffer.from(data, 'base64') }
}

export async function snapshot(plan, room) {
  const pose = room === undefined ? plan.spawn : (await walk(plan)).rooms.find(({ id }) => id === room)
  if (!pose) throw Error('Unknown or unreachable room')
  return withScene(plan, async (page) => (await shot(page, pose)).png)
}

async function backgroundCheck(page) {
  await page.evaluate(() => window.diagnostics.suspend())
  await page.send('Page.setWebLifecycleState', { state: 'frozen' })
  await delay(250)
  await page.send('Page.setWebLifecycleState', { state: 'active' })
  await page.send('Emulation.setFocusEmulationEnabled', { enabled: true })
  return page.evaluate(() => window.diagnostics.resume())
}

export function diagnoseScene(plan, route, dir) {
  return withScene(plan, async (page) => {
    const shots = []
    for (const pose of [plan.spawn, ...route.rooms]) {
      const { stats, png } = await shot(page, pose)
      // IDs are untrusted scene data and never become file names.
      const file = 'view-' + shots.length + '.png'
      await writeFile(join(dir, file), png, { flag: 'wx', mode: 0o600 })
      shots.push({ file, pose, ...stats })
    }
    await page.evaluate((pose) => window.diagnostics.view(pose), plan.spawn)
    const background = await backgroundCheck(page)
    const profile = await page.evaluate(() => window.diagnostics.profile())
    return { viewport, shots, background, profile }
  })
}
