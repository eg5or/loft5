import * as T from 'three'
import { compile } from './world.js'
import { buildScene, pick, release } from './scene.js'
import { frameClock, headMotion, renderScale } from './motion.js'
import type { MountOptions, Runtime, Target } from './types.js'

/** One isolated viewport. External controls can bind to move, look and use. */
export function mount(container: HTMLElement, input: unknown, options: MountOptions = {}): Runtime {
  const world = compile(input)
  const renderer = new T.WebGLRenderer({ antialias: true })
  const { scene, sync } = buildScene(world)
  renderer.toneMapping = T.ACESFilmicToneMapping
  const camera = new T.PerspectiveCamera(64, 1, 0.035, 180)
  const canvas = renderer.domElement
  const controls = options.controls !== false
  canvas.style.display = 'block'
  canvas.style.width = canvas.style.height = '100%'
  if (controls) {
    canvas.tabIndex = 0
    canvas.style.touchAction = 'none'
  }
  container.append(canvas)
  const { spawn } = world.plan
  let yaw = spawn.yaw,
    pitch = spawn.pitch ?? -6
  const rad = Math.PI / 180
  const motion = headMotion()
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const { position: p } = world
  const keys = new Set<string>()
  const clock = frameClock()
  let disposed = false,
    forward = 0,
    right = 0,
    activeUntil = 0
  function pose(dt = 0, distance = 0, lateral = 0) {
    const head = motion(dt, distance, lateral, reduced.matches)
    camera.position.set(p.x, 1.59 + head.height, p.z)
    camera.rotation.set(pitch * rad + head.pitch, -yaw * rad, head.roll, 'YXZ')
    camera.updateMatrixWorld()
  }
  pose()
  function move(f: number, r: number) {
    if (!Number.isFinite(f) || !Number.isFinite(r)) return
    forward = T.MathUtils.clamp(f, -5, 5)
    right = T.MathUtils.clamp(r, -5, 5)
  }
  function look(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    yaw = (yaw + x) % 360
    pitch = T.MathUtils.clamp(pitch + y, -85, 85)
    activeUntil = performance.now() + 240
  }
  const pointer = new T.Vector2()
  const ray = new T.Raycaster(undefined, undefined, 0, 2.7)
  let last: Target | null = null
  function aim(afterDraw = false) {
    if (!afterDraw) scene.updateMatrixWorld()
    ray.setFromCamera(pointer, camera)
    const target = pick(world, scene, ray)
    if (target?.id !== last?.id || target?.action !== last?.action) {
      last = target
      options.onTarget?.(target)
    }
    return target
  }
  function use() {
    if (disposed) return false
    // A turn and a click can arrive in the same frame. Use the latest yaw and pitch.
    pose()
    const target = aim()
    if (!target || !world.toggle(target.id)) return false
    sync()
    activeUntil = performance.now() + 600
    options.onUse?.(target)
    return true
  }
  const controller = new AbortController()
  const { signal } = controller
  let drag: { id: number; x: number; y: number; travel: number } | undefined
  function reset() {
    keys.clear()
    move(0, 0)
    drag = undefined
  }
  const locked = () => document.pointerLockElement === canvas
  if (controls) {
    window.addEventListener(
      'keydown',
      (e) => {
        if (!locked() && document.activeElement !== canvas) return
        if (e.metaKey || e.altKey || e.ctrlKey) return
        if (e.code === 'KeyE' && !e.repeat) use()
        keys.add(e.code)
      },
      { signal },
    )
    window.addEventListener('keyup', (e) => keys.delete(e.code), { signal })
    canvas.addEventListener('blur', reset, { signal })
    document.addEventListener('pointerlockchange', reset, { signal })
    document.addEventListener(
      'mousemove',
      (e) => {
        if (locked()) look(e.movementX * 0.145, -e.movementY * 0.145)
      },
      { signal },
    )
    canvas.addEventListener(
      'pointerdown',
      (e) => {
        if (e.button !== 0 || drag) return
        canvas.focus({ preventScroll: true })
        if (locked()) {
          use()
          return
        }
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 }
        // Capture and pointer lock are mutually exclusive. If lock is denied,
        // drag still works while the pointer is over the viewport.
        if (e.pointerType === 'mouse' && canvas.requestPointerLock) {
          const pending = canvas.requestPointerLock()
          pending?.catch(() => {})
        } else canvas.setPointerCapture(e.pointerId)
      },
      { signal },
    )
    canvas.addEventListener(
      'pointermove',
      (e) => {
        if (locked() || drag?.id !== e.pointerId) return
        const x = e.clientX - drag.x,
          y = e.clientY - drag.y
        drag.x = e.clientX
        drag.y = e.clientY
        drag.travel += Math.hypot(x, y)
        look(x * 0.24, -y * 0.24)
      },
      { signal },
    )
    window.addEventListener(
      'pointerup',
      (e) => {
        if (drag?.id !== e.pointerId) return
        const tap = drag.travel < 5 && !locked() && e.pointerType !== 'mouse'
        drag = undefined
        if (tap) use()
      },
      { signal },
    )
    canvas.addEventListener(
      'lostpointercapture',
      (e) => {
        if (drag?.id === e.pointerId) drag = undefined
      },
      { signal },
    )
  }
  window.addEventListener('blur', reset, { signal })
  const touch = matchMedia('(pointer:coarse)').matches
  function resize() {
    if (disposed) return
    const w = Math.max(container.clientWidth, 1),
      h = Math.max(container.clientHeight, 1)
    const ratio = renderScale(w, h, window.devicePixelRatio || 1, touch, renderer.capabilities.maxTextureSize)
    renderer.setDrawingBufferSize(w, h, ratio)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  let frame = 0,
    prev = 0,
    scan = 0
  const key = (name: string) => Number(keys.has(name))
  function tick(now: number) {
    if (disposed || document.hidden) return
    frame = requestAnimationFrame(tick)
    const active = now < activeUntil || keys.size > 0 || forward !== 0 || right !== 0
    if (!clock(now, active)) return
    const dt = prev ? Math.min(0.06, Math.max(0, (now - prev) / 1000)) : 0
    prev = now
    const f = key('KeyW') - key('KeyS'),
      s = key('KeyD') - key('KeyA')
    const speed = (key('ShiftLeft') || key('ShiftRight') ? 3.15 : 1.75) / Math.max(1, Math.hypot(f, s))
    const z = forward + f * speed,
      x = right + s * speed
    const sin = Math.sin(yaw * rad),
      cos = Math.cos(yaw * rad),
      px = p.x,
      pz = p.z
    world.update(dt)
    world.move((x * cos + z * sin) * dt, (x * sin - z * cos) * dt)
    const dx = p.x - px,
      dz = p.z - pz
    pose(dt, Math.hypot(dx, dz), dt ? (dx * cos + dz * sin) / dt : 0)
    sync()
    renderer.render(scene, camera)
    if (options.onTarget && now >= scan) {
      scan = now + (active ? 66 : 170)
      aim(true)
    }
  }
  function visibility() {
    reset()
    cancelAnimationFrame(frame)
    prev = 0
    if (!document.hidden) frame = requestAnimationFrame(tick)
  }
  document.addEventListener('visibilitychange', visibility, { signal })
  visibility()
  function dispose() {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frame)
    controller.abort()
    observer.disconnect()
    if (locked()) document.exitPointerLock()
    release(scene)
    renderer.dispose()
    canvas.remove()
  }
  return { scene, camera, renderer, move, look, use, dispose }
}
