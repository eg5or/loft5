// Developer probe only. No WebGPU or native test scaffolding is bundled into LOFT5.
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright'

const root = fileURLToPath(new URL('../', import.meta.url))
const input = process.argv.slice(2)
const example = input.find((s) => !s.startsWith('--')) ?? 'residence'
if (!['residence', 'atelier'].includes(example)) throw Error('Use residence or atelier')
const plan = JSON.parse(await readFile(join(root, 'examples', example + '.json'), 'utf8'))
const native = input.includes('--wk')
const appOnly = input.includes('--smoke')
async function bundle(compare) {
  const module = await build({
    stdin: {
      resolveDir: root,
      contents:
        "export {mount} from './dist/runtime.js';" +
        (compare
          ? "export {compile} from './dist/world.js'; export {buildScene,release} from './dist/scene.js'; export * as T from 'three'; export { WebGPURenderer } from 'three/webgpu'"
          : ''),
    },
    format: 'iife',
    globalName: 'loft',
    bundle: true,
    write: false,
    minify: true,
    target: 'es2022',
  })
  return module.outputFiles[0].text
}

// An actual walk, using WebGL2 and the normal runtime, materials, animation and effects.
// Keep separate from the backend microbenchmark to avoid suggesting WebGPU feature parity.
async function smoke(plan) {
  const check = (flag, label) => {
    if (!flag) throw Error(label)
  }
  const app = loft.mount(document.body, plan, { controls: false, storageKey: false, quality: 'low' })
  const gl = app.renderer.getContext()
  let shaderErrors = 0
  app.renderer.debug.onShaderError = () => {
    shaderErrors++
  }
  try {
    const frame = () =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('WebGL frame timeout')), 15000)
        requestAnimationFrame(() => {
          clearTimeout(timer)
          const stats = app.stats()
          const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
          gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, data)
          let min = 255,
            max = 0
          for (let n = 0; n < data.length; n += 64) {
            min = Math.min(min, data[n])
            max = Math.max(max, data[n])
          }
          resolve({
            width: stats.width,
            height: stats.height,
            calls: stats.calls,
            triangles: stats.triangles,
            range: max - min,
            error: gl.getError(),
          })
        })
      })
    const start = await frame()
    const before = app.camera.quaternion.clone()
    app.configure({ hour: 22, weather: 'rain' })
    app.look(70, -7)
    const turn = await frame()
    check(start.triangles > 0 && turn.triangles > 0, 'Missing geometry')
    check(start.range > 5 && turn.range > 5, 'Blank frame')
    check(!shaderErrors && !start.error && !turn.error, 'GL or shader error')
    check(app.camera.quaternion.angleTo(before) > 0.1, 'Camera did not turn')
    return { start, turn }
  } finally {
    app.dispose()
    check(!document.querySelector('canvas'), 'Canvas not removed')
  }
}

// Comparable work only: same meshes/instances, pose path and unlit material. One
// completion fence per batch. These timings do not predict frame rate for the game.
async function compare({ plan, backend }) {
  const { T, buildScene, compile, release, WebGPURenderer } = loft
  const wgpu = backend === 'webgpu'
  if (wgpu && !navigator.gpu) return { backend, unavailable: 'No WebGPU' }
  if (wgpu && !(await navigator.gpu.requestAdapter())) return { backend, unavailable: 'No GPU adapter' }
  const { scene } = buildScene(compile(plan))
  const previous = []
  const material = new T.MeshBasicMaterial({ color: 0xb4aa96 })
  scene.traverse((n) => {
    if (n.isMesh) {
      previous.push([n, n.material])
      n.material = material
    } else if (n.isLight || n.isLine || n.isPoints || n.isSprite) n.visible = false
  })
  const camera = new T.PerspectiveCamera(64, 16 / 9, 0.022, 180)
  camera.position.set(plan.spawn.at[0], 1.6, plan.spawn.at[1])
  const t = performance.now()
  const renderer = wgpu ? new WebGPURenderer({ antialias: false }) : new T.WebGLRenderer({ antialias: false })
  const errors = []
  let gl, device
  try {
    if (wgpu) {
      await renderer.init()
      if (!renderer.backend.isWebGPUBackend) return { backend, unavailable: 'Three.js selected a fallback' }
      device = renderer.backend.device
      device.addEventListener('uncapturederror', (e) => errors.push(e.error.message))
    } else gl = renderer.getContext()
    renderer.setSize(960, 540, false)
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const adapter = wgpu
      ? device.adapterInfo?.architecture || 'WebGPU'
      : ext
        ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : 'WebGL2'
    const sample = new Uint8Array(4)
    function draw(i) {
      camera.rotation.set(-0.1, (-(plan.spawn.yaw + i * 30) * Math.PI) / 180, 0, 'YXZ')
      renderer.info.reset()
      renderer.render(scene, camera)
      return renderer.info.render.triangles
    }
    const finish = async () => {
      if (wgpu) await device.queue.onSubmittedWorkDone()
      else {
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, sample)
        if (gl.getError() !== gl.NO_ERROR) throw Error('GL error')
      }
    }
    draw(0)
    await finish()
    const firstMs = performance.now() - t
    // Measure renderer-specific screen passes (WebGPU output colour conversion
    // draws a fullscreen triangle), rather than hard-coding their count.
    renderer.info.reset()
    renderer.render(new T.Scene(), camera)
    const screenTriangles = renderer.info.render.triangles
    await finish()
    const timings = []
    const triangles = []
    for (let batch = -1; batch < 7; batch++) {
      const start = performance.now()
      for (let i = 0; i < 12; i++) {
        const count = draw(i)
        if (batch === 0) triangles.push(count - screenTriangles)
      }
      await finish()
      if (batch >= 0) timings.push((performance.now() - start) / 12)
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
    if (errors.length) throw Error(errors[0])
    if (triangles.some((t) => !Number.isFinite(t) || t < 1)) throw Error('Missing triangles')
    return {
      backend,
      adapter,
      screenTriangles,
      firstMs: +firstMs.toFixed(2),
      triangles,
      batchAvgMs: timings.map((t) => +t.toFixed(3)),
      medianMs: +timings.sort((a, b) => a - b)[3].toFixed(3),
    }
  } finally {
    for (const [mesh, original] of previous) mesh.material = original
    release(scene)
    material.dispose()
    renderer.dispose()
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
const style =
  '<!doctype html><meta charset="utf-8"><style>body{margin:0;height:100vh;overflow:hidden}</style><body>'
const normal = await bundle(false)
const source = appOnly || input.includes('--wk-only') ? null : await bundle(true)

async function runBrowser(type) {
  const name = type.name()
  if (!existsSync(type.executablePath())) return { name, unavailable: 'Browser not installed' }
  const options =
    name === 'chromium' && process.platform === 'darwin'
      ? { args: ['--enable-gpu', '--use-angle=metal'] }
      : {}
  const browser = await type.launch(options)
  try {
    const errors = []
    const page = await browser.newPage({
      offline: true,
      viewport: { width: 720, height: 405 },
      serviceWorkers: 'block',
    })
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.route('**/*', (route) =>
      route.request().url() === 'https://loft5.invalid/'
        ? route.fulfill({ contentType: 'text/html', body: style })
        : route.abort(),
    )
    await page.goto('https://loft5.invalid/')
    await page.addScriptTag({ content: normal })
    const smokeResult = await page.evaluate(smoke, plan)
    const results = []
    if (source && name === 'chromium') {
      for (let pass = 0; pass < 4; pass++) {
        await page.goto('https://loft5.invalid/')
        await page.addScriptTag({ content: source })
        const paths = []
        for (const api of pass % 2 ? ['webgpu', 'webgl2'] : ['webgl2', 'webgpu']) {
          const run = await page.evaluate(compare, { plan, backend: api })
          results.push({ pass, ...run })
          if (run.triangles) paths.push(run.triangles)
        }
        if (paths.length === 2 && JSON.stringify(paths[0]) !== JSON.stringify(paths[1]))
          throw Error('Triangle paths differ ' + JSON.stringify(paths))
      }
    }
    if (errors.length) throw Error(errors[0])
    return { name, version: browser.version(), example, smoke: smokeResult, results }
  } finally {
    await browser.close()
  }
}
for (const type of input.includes('--wk-only') ? [] : [chromium, firefox, webkit]) {
  try {
    console.log(JSON.stringify(await runBrowser(type)))
  } catch (err) {
    process.exitCode = 1
    console.error(type.name(), err)
  }
}

// Optional native, nonpersistent WebKit on macOS, with a temporary local HTML
// file. The user's browser is never attached and its website data is not used.
async function runNative() {
  const swift = String.raw`
import AppKit
import WebKit
class Sink:NSObject,WKScriptMessageHandler {
  func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage) {
    guard let text=message.body as? String else {exit(2)}
    print(text)
    exit(0)
  }
}
let app=NSApplication.shared
app.setActivationPolicy(.prohibited)
let config=WKWebViewConfiguration()
config.websiteDataStore=WKWebsiteDataStore.nonPersistent()
config.userContentController.add(Sink(),name:"result")
let rect=NSRect(x:0,y:0,width:720,height:405)
let view=WKWebView(frame:rect,configuration:config)
let win=NSWindow(contentRect:rect,styleMask:.borderless,backing:.buffered,defer:false)
win.contentView=view
win.ignoresMouseEvents=true
win.setFrameOrigin(NSPoint(x:-30000,y:-30000))
win.orderFrontRegardless()
let url=URL(fileURLWithPath:CommandLine.arguments[1])
view.loadFileURL(url,allowingReadAccessTo:url)
DispatchQueue.main.asyncAfter(deadline:.now()+20){ print("{\"error\":\"WebKit timeout\"}");exit(2) }
app.run()
`
  const temp = await mkdtemp(join(tmpdir(), 'loft5-webkit-'))
  try {
    const shell = join(temp, 'local.swift')
    const html = join(temp, 'test.html')
    const launch =
      'const done=value=>window.webkit.messageHandlers.result.postMessage(JSON.stringify(value));window.onerror=message=>done({error:String(message)});'
    // Background WKWebView suspends requestAnimationFrame. Explicitly drive
    // pending callbacks to exercise native WebKit WebGL, without opening a
    // visible window or inferring anything about Safari presentation speed.
    const manual = `
      const manualClock=document.hidden
      if(manualClock){
        Object.defineProperty(document,'hidden',{get:()=>false})
        let index=0, step=0
        const batch=new Map()
        window.cancelAnimationFrame=id=>batch.delete(id)
        window.requestAnimationFrame=fn=>{
          if(!batch.size&&step<5)queueMicrotask(()=>{
            const scheduled=[...batch.values()]
            batch.clear()
            const time=performance.now()+step++*17
            for(const callback of scheduled)callback(time)
          })
          batch.set(++index,fn)
          return index
        }
      }
    `
    const run =
      manual +
      ';(' +
      smoke.toString() +
      ')(' +
      JSON.stringify(plan) +
      ').then(smoke=>done({name:"WKWebView",ua:navigator.userAgent,manualClock,smoke}),error=>done({error:String(error)}))'
    const script = (code) => '<script>' + code.replaceAll('</script', '<\\/script') + '</script>'
    const csp =
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none';script-src 'unsafe-inline';style-src 'unsafe-inline';connect-src 'none'\">"
    await writeFile(shell, swift)
    await writeFile(
      html,
      style.replace('<style>', csp + '<style>') + script(launch) + script(normal) + script(run),
    )
    const result = spawnSync('/usr/bin/swift', [shell, html], { encoding: 'utf8', timeout: 90000 })
    const answer = JSON.parse(result.stdout || '{}')
    if (result.status !== 0 || answer.error || !answer.smoke)
      throw Error([answer.error, result.error, result.stderr].join(' '))
    return answer
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
}
if (native || input.includes('--wk-only')) {
  if (process.platform !== 'darwin' || !existsSync('/usr/bin/swift'))
    console.log(JSON.stringify({ name: 'WKWebView', unavailable: 'Requires macOS with Swift' }))
  else console.log(JSON.stringify(await runNative()))
}
