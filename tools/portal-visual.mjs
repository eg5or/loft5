import { build } from 'esbuild'
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
const { values } = parseArgs({
  options: {
    control: { type: 'boolean' },
    scene: { type: 'string', default: 'examples/residence.json' },
    spin: { type: 'string', default: '8' },
    width: { type: 'string', default: '480' },
  },
})
const plan = JSON.parse(await readFile(values.scene))
const spin = +values.spin,
  width = +values.width
if (!(Number.isInteger(spin) && spin > 0 && spin <= 36 && width >= 240 && width <= 1920))
  throw Error('Use 1..36 views and a 240..1920 px buffer.')
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
 export * as T from 'three'
 export {buildScene,release} from './dist/scene.js'
 export {compile} from './dist/world.js'
 export {devices} from './dist/devices.js'
 export {createEffects} from './dist/effects.js'
 export {roomDraw} from './dist/portals.js'
`,
  },
  write: false,
  bundle: true,
  format: 'iife',
  globalName: 'suite',
})
const browser = await chromium.launch({
  args:
    process.env.LOFT5_ANGLE === 'metal'
      ? ['--enable-gpu', '--use-angle=metal']
      : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
try {
  const page = await browser.newPage({ offline: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.addScriptTag({ content: outputFiles[0].text })
  const result = await page.evaluate(
    async ({ plan, spin, width, control }) => {
      const { T, buildScene, release, compile, devices, createEffects, roomDraw } = suite
      const world = compile(plan)
      const { scene, props, animate, sync } = buildScene(world)
      const h = Math.round((width * 9) / 16)
      const r = new T.WebGLRenderer({ antialias: true })
      r.toneMapping = T.ACESFilmicToneMapping
      r.setSize(width, h)
      const gl = r.getContext()
      const camera = new T.PerspectiveCamera(64, width / h, 0.022, 180)
      scene.add(camera)
      const effects = createEffects(r, scene, camera, world)
      const service = devices(scene, world, props, () => {})
      const portals = roomDraw(scene, world)
      const stats = {
        poses: 0,
        rooms: plan.rooms.length,
        compared: 0,
        changedPixels: 0,
        peak: 0,
        original: 0,
        selected: 0,
        worst: [],
      }
      const a = new Uint8Array(width * h * 4),
        b = new Uint8Array(a.length)
      // Freeze shader time, animation, lights and exposure while comparing.
      const pixelPair = (x, z, yaw, pitch, style) => {
        camera.position.set(x, style.crouching ? 1.06 : 1.59, z)
        camera.rotation.set(pitch, -yaw, 0, 'YXZ')
        camera.updateMatrixWorld()
        sync()
        animate(0, camera)
        service.step(0, camera, true)
        effects.update(0,style)
        effects.render() // Populate the shared shadow cache first.
        effects.render()
        gl.readPixels(0, 0, width, h, gl.RGBA, gl.UNSIGNED_BYTE, a)
        stats.original += r.info.render.calls
        effects.render(control?undefined:portals)
        gl.readPixels(0, 0, width, h, gl.RGBA, gl.UNSIGNED_BYTE, b)
        stats.selected += r.info.render.calls
        if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw Error('Lost render target')
        let changed = 0,
          peak = 0
        for (let i = 0; i < a.length; i += 4) {
          const d = Math.max(
            Math.abs(a[i] - b[i]),
            Math.abs(a[i + 1] - b[i + 1]),
            Math.abs(a[i + 2] - b[i + 2]),
          )
          if (d > 2) changed++
          peak = Math.max(peak, d)
        }
        stats.poses++
        stats.compared += width * h
        stats.changedPixels += changed
        stats.peak = Math.max(peak, stats.peak)
        if (changed) {
          stats.worst.push({ x, z, yaw, pitch, changed, peak, weather: style.weather })
          stats.worst.sort((a, b) => b.changed - a.changed)
          stats.worst.length = Math.min(5, stats.worst.length)
        }
      }
      for (const [weather, hour, open, crouching] of [
        ['clear', 15, true, false],
        ['rain', 21, false, true],
        ['snow', 8, true, true],
      ]) {
        const style = {
          quality: 'high',
          weather,
          hour,
          crouching,
          exposure: false,
          muted: true,
          reflections: true,
          bloom: true,
          pbr: true,
          contacts: true,
          indirect: true,
          volume: true,
        }
        for (const door of world.doors) {
          door.open = open
          door.progress = open ? 1 : 0
          door.bounds[door.alongX ? 'width' : 'depth'] = open ? 0 : door.width
        }
        world.dirty()
        world.update(0)
        const points = []
        for (const room of plan.rooms) {
          const ps = []
          for (let i = 1; i < 20; i++)
            for (let j = 1; j < 20; j++) {
              const x = room.at[0] + room.size[0] * i * 0.05,
                z = room.at[1] + room.size[1] * j * 0.05
              if (world.clear(x, z)) ps.push({ x, z, d: Math.hypot(i - 10, j - 10) })
            }
          const mid = ps.sort((a, b) => a.d - b.d)[0]
          if (!mid) throw Error('Unreachable room')
          points.push([mid.x, mid.z])
        }
        if (open) for (const d of world.doors) if (world.clear(...d.at)) points.push(d.at)
        for (const [x, z] of points) {
          for (let i = 0; i < spin; i++)
            pixelPair(x, z, (i * Math.PI * 2) / spin, i % 2 ? -0.11 : -0.44, style)
          await new Promise(requestAnimationFrame)
        }
      }
      service.dispose()
      effects.dispose()
      release(scene)
      r.dispose()
      return stats
    },
    { plan, width, spin,control:!!values.control },
  )
  console.log(JSON.stringify(result))
  if (errors.length || result.changedPixels)
    throw Error(errors[0] ?? 'Investigate differences above two colour levels')
} finally {
  await browser.close()
}
