import { mount } from '../dist/index.js'

const nextFrame = () => new Promise(requestAnimationFrame)
const rounded = (n) => Math.round(n * 100) / 100

window.startDiagnostics = (plan) => {
  document.body.style.cssText = 'margin:0;height:100vh;overflow:hidden'
  const app = mount(document.body, plan, { controls: false, quality: 'high', muted: true, storageKey: false })
  const errors = []
  window.addEventListener('error', (event) => errors.push(event.message))
  window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)))
  const { renderer, world, scene } = app
  const gl = renderer.getContext()
  function counts() {
    const buffers = new Set()
    let lights = 0,
      activeLights = 0
    scene.traverseVisible((node) => {
      if (node.isLight) {
        lights++
        if (node.intensity > 0) activeLights++
      }
      if (!node.geometry) return
      for (const a of [
        node.geometry.index,
        ...Object.values(node.geometry.attributes),
        node.instanceMatrix,
        node.instanceColor,
      ]) {
        if (a?.array) buffers.add(a.array.buffer)
      }
    })
    const { geometries, textures, triangles, calls, quality } = app.stats()
    return {
      quality,
      triangles,
      calls,
      lights,
      activeLights,
      memory: {
        geometries,
        textures,
        geometryBytes: [...buffers].reduce((n, buffer) => n + buffer.byteLength, 0),
        jsHeapBytes: performance.memory?.usedJSHeapSize,
      },
    }
  }

  // Force active rendering, warm up shaders before sampling, and wait for the GPU.
  // This measures end-to-end frame intervals (including display sync), not GPU time alone.
  async function sample(frames) {
    for (let i = 0; i < 3; i++) {
      app.look(0, 0)
      await nextFrame()
    }
    gl.finish()
    const start = performance.now()
    const first = renderer.info.render.frame
    for (let i = 0; i < frames; i++) {
      app.look(0, 0)
      await nextFrame()
      gl.finish()
    }
    if (renderer.info.render.frame === first) throw Error('Rendering stalled')
    if (errors.length) throw Error(errors[0])
    if (gl.isContextLost()) throw Error('WebGL context lost')
    const ms = (performance.now() - start) / frames
    return { ...counts(), frames, ms: rounded(ms), fps: rounded(1000 / ms) }
  }

  // Read once after timing in the same animation frame. Compare the rendered pixels
  // with an all-off reference, independently of wall-clock speed.
  function pixels() {
    const buffer = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, buffer)
    if (gl.getError() !== gl.NO_ERROR) throw new Error('Unable to capture rendering for comparison')
    return buffer
  }
  function visualChange(base, frame) {
    let delta = 0,
      peak = 0,
      changed = 0,
      clipped = 0
    for (let i = 0; i < base.length; i += 4) {
      const diff =
        (Math.abs(base[i] - frame[i]) +
          Math.abs(base[i + 1] - frame[i + 1]) +
          Math.abs(base[i + 2] - frame[i + 2])) /
        3
      delta += diff
      peak = Math.max(peak, diff)
      if (diff > 2) changed++
      if (frame[i] >= 254 && frame[i + 1] >= 254 && frame[i + 2] >= 254) clipped++
    }
    const n = base.length / 4
    return {
      meanRgbDelta: rounded(delta / n),
      maxRgbDelta: rounded(peak),
      changedPercent: rounded((changed * 100) / n),
      whiteClipPercent: rounded((clipped * 100) / n),
    }
  }
  const lifecycle = []
  for (const type of ['visibilitychange', 'freeze', 'resume'])
    document.addEventListener(type, (event) =>
      lifecycle.push({
        type,
        trusted: event.isTrusted,
        hidden: document.hidden,
        frame: renderer.info.render.frame,
        at: [world.position.x, world.position.z],
      }),
    )
  window.diagnostics = {
    async view({ at: [x, z], yaw, pitch }) {
      if (!app.poseAt(x, z, yaw, pitch ?? -6)) throw Error('Camera pose blocked')
      return sample(8)
    },
    async profile() {
      const flags = ['exposure', 'bloom', 'volume', 'reflections', 'pbr', 'indirect', 'contacts']
      const off = Object.fromEntries(flags.map((key) => [key, false]))
      app.configure(off)
      const baseline = await sample(10)
      const reference = pixels()
      const effects = {}
      for (const key of flags) {
        app.configure({ ...off, [key]: true })
        const result = await sample(10)
        effects[key] = {
          ...result,
          visual: visualChange(reference, pixels()),
          deltaMs: rounded(result.ms - baseline.ms),
          deltaCalls: result.calls - baseline.calls,
        }
      }
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      const backend = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
      return { backend, baseline, effects }
    },
    suspend() {
      app.move(1, 0)
    },
    async resume() {
      await sample(3)
      const hidden = lifecycle.find((e) => e.type === 'visibilitychange' && e.hidden)
      const visible = lifecycle.find((e) => e.type === 'visibilitychange' && !e.hidden)
      const resumed = visible && renderer.info.render.frame > visible.frame
      const displacement =
        hidden && Math.hypot(world.position.x - hidden.at[0], world.position.z - hidden.at[1])
      const frozen = lifecycle.some((e) => e.type === 'freeze') && lifecycle.some((e) => e.type === 'resume')
      return {
        ok: Boolean(frozen && resumed && hidden && visible.frame === hidden.frame && displacement < 1e-5),
        lifecycle,
        displacement,
        resumed,
      }
    },
    dispose() {
      app.dispose()
    },
  }
}
