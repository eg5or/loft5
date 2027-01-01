import { roomDraw } from './portals.js'
import { devices } from './devices.js'
import * as T from 'three'
import { carryClearance } from './clearance.js'
import { compile } from './world.js'
import { buildScene, pick, release, releaseLighting } from './scene.js'
import { inside } from './layout.js'
import { placement } from './furniture.js'
import { frameClock, renderScale } from './motion.js'
import { createBody } from './body.js'
import { createEffects, type EffectSettings } from './effects.js'
import { qualityController } from './performance.js'
import { persistence } from './storage.js'
import { createPhysics } from './physics.js'
import type { MountOptions, Runtime, Target, Settings } from './types.js'

export function mount(container: HTMLElement, input: unknown, options: MountOptions = {}): Runtime {
  const world = compile(input),
    { plan, player, position: p } = world
  const report = (msg: string) => options.onMessage?.(msg)
  const keyName = options.storageKey ?? plan.id
  let saves: ReturnType<typeof persistence> | undefined
  const unavailable = () => report('storage')
  if (keyName)
    try {
      saves = persistence(world, keyName, window.localStorage, unavailable)
    } catch {
      unavailable()
    }
  const renderer = new T.WebGLRenderer({ antialias: true })
  const { scene, sync, props, animate } = buildScene(world)
  renderer.toneMapping = T.ACESFilmicToneMapping
  const camera = new T.PerspectiveCamera(64, 1, 0.022, 180)
  scene.add(camera)
  const canvas = renderer.domElement,
    controls = options.controls !== false
  canvas.style.display = 'block'
  canvas.style.width = canvas.style.height = '100%'
  if (controls) {
    canvas.tabIndex = 0
    canvas.style.touchAction = 'none'
  }
  container.append(canvas)
  const touch = matchMedia('(pointer:coarse)').matches
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const autoTier = navigator.hardwareConcurrency <= 3 ? 'low' : touch ? 'medium' : 'high'
  const adaptive = qualityController(autoTier)
  let mode = options.quality ?? 'auto',
    resolution = options.resolution ?? 'balanced'
  const config: EffectSettings = {
    quality: mode === 'auto' ? autoTier : mode,
    weather: options.weather ?? 'clear',
    hour: options.hour ?? 15.5,
    muted: options.muted ?? true,
    exposure: options.exposure ?? true,
    bloom: options.bloom ?? true,
    volume: options.volume ?? true,
    reflections: options.reflections ?? true,
    pbr: options.pbr ?? true,
    contacts: options.contacts ?? true,
    indirect: options.indirect ?? true,
  }
  const constrain = carryClearance(world, camera.position)
  const avatar = createBody(scene, camera, world)
  const effects = createEffects(renderer, scene, camera, world, options.finishPack)
  const systems = devices(scene, world, props, report, options.plugins)
  const portal = roomDraw(scene, world)
  const { spawn } = plan
  let yaw = spawn.yaw,
    pitch = spawn.pitch ?? -6
  const rad = Math.PI / 180,
    keys = new Set<string>(),
    clock = frameClock()
  let disposed = false,
    forward = 0,
    right = 0,
    activeUntil = 0,
    inspect = false,
    handYaw = 0,
    handPitch = 0,
    examine = 0
  let seat = 0,
    seatYaw = 0,
    seatFrom = 0,
    transition = 1,
    fromX = p.x,
    fromZ = p.z,
    reachUntil = 0,
    reachId = '',
    crouchLock = false
  const reach = new T.Vector3(),
    pointer = new T.Vector2(),
    ray = new T.Raycaster(undefined, undefined, 0, 2.7)
  const forwardDir = new T.Vector3()
  let last: Target | null = null
  type Physics = Awaited<ReturnType<typeof createPhysics>>
  let physics: Physics | undefined,
    pending: Promise<void> | undefined,
    busy = false
  let releasePose: { mesh: T.Group; from: T.Vector3; angle: T.Quaternion; t: number } | undefined
  function ready() {
    if (!pending)
      pending = createPhysics(world)
        .then((v) => {
          if (disposed) v.dispose()
          else physics = v
        })
        .catch(() => {
          pending = undefined
          report('physics')
        })
    return pending
  }
  function wake() {
    if (config.muted) return
    avatar.unlock()
    effects.update(0, config)
    effects.unlock()
  }
  function configure(settings: Settings) {
    if (disposed) return
    if (settings.resolution) resolution = settings.resolution
    if (settings.quality) {
      mode = settings.quality
      config.quality = mode === 'auto' ? autoTier : mode
      adaptive.reset(config.quality)
    }
    if (settings.resolution || settings.quality) resize()
    for (const k of [
      'exposure',
      'volume',
      'reflections',
      'bloom',
      'muted',
      'pbr',
      'contacts',
      'indirect',
    ] as const)
      if (typeof settings[k] === 'boolean') config[k] = settings[k]
    if (settings.weather) config.weather = settings.weather
    if (settings.hour !== undefined && Number.isFinite(settings.hour))
      config.hour = T.MathUtils.clamp(settings.hour, 0, 24)
    if (settings.muted === false) wake()
    activeUntil = performance.now() + 800
  }
  function pose(dt = 0) {
    transition = Math.min(1, transition + dt * 1.83)
    const t = transition * transition * (3 - 2 * transition)
    const u = reduced.matches ? 1 : t
    const x = T.MathUtils.lerp(fromX, p.x, u),
      z = T.MathUtils.lerp(fromZ, p.z, u)
    seat = player.seat ? u : 1 - u
    const turn = player.seat ? seatFrom + (yaw - seatFrom) * u : yaw
    const item = player.held
    const surface = plan.rooms.find((r) => inside([x, z], r))?.floorType
    examine = T.MathUtils.damp(examine, inspect ? 1 : 0, 18, dt)
    avatar.update(dt, {
      x,
      y: player.y,
      z,
      yaw: turn,
      pitch,
      grounded: player.grounded,
      vy: player.vy,
      crouch: player.crouch,
      floor: world.floorAt,
      surface,
      muted: config.muted,
      seated: seat,
      squeeze: player.squeeze,
      reduced: reduced.matches,
      reachId,
      reach: performance.now() < reachUntil ? reach : undefined,
      held: item
        ? {
            constrain,
            object: props.get(item.id)!,
            kind: item.kind,
            size: item.size,
            examine,
            yaw: handYaw,
            pitch: handPitch,
          }
        : undefined,
    })
    if (releasePose) {
      const r = releasePose
      r.t = Math.min(1, r.t + dt * 4.5)
      const ease = (1 - r.t) ** 2
      r.mesh.position.lerp(r.from, ease)
      r.mesh.position.y += Math.sin(Math.PI * r.t) * 0.053
      r.mesh.quaternion.slerp(r.angle, ease)
      if (r.t >= 1) releasePose = undefined
    }
  }
  pose()
  function move(f: number, r: number) {
    if (!Number.isFinite(f) || !Number.isFinite(r)) return
    forward = T.MathUtils.clamp(f, -5, 5)
    right = T.MathUtils.clamp(r, -5, 5)
  }
  function look(x: number, y: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    if (inspect) {
      handYaw = (handYaw + x) % 360
      const range = player.held?.kind === 'mug' || player.held?.kind === 'bottle' ? 170 : 85
      handPitch = T.MathUtils.clamp(handPitch + y, -range, range)
    } else {
      yaw = player.seat ? T.MathUtils.clamp(yaw + x, seatYaw - 88, seatYaw + 88) : (yaw + x) % 360
      pitch = T.MathUtils.clamp(pitch + y, -85, 85)
    }
    activeUntil = performance.now() + 340
  }
  function aimRay() {
    scene.updateMatrixWorld()
    ray.setFromCamera(pointer, camera)
  }
  function placeAt() {
    const item = player.held
    if (!item || inspect) return
    for (const hit of ray.intersectObjects(scene.children, true)) {
      let node: T.Object3D | null = hit.object,
        id: string | undefined,
        skip = false
      for (; node; node = node.parent) {
        if (!node.visible || node.userData.pickThrough || node.userData.loftBody) {
          skip = true
          break
        }
        if (node.userData.furniture) id = node.userData.furniture
      }
      if (skip) continue
      const { x, y, z } = hit.point
      if (
        Math.hypot(p.x - x, p.z - z) > 1.85 ||
        !hit.face ||
        hit.face.normal.clone().transformDirection(hit.object.matrixWorld).y < 0.85
      )
        return
      const spot = placement(plan, world.props, item, x, z, id, player.y)
      if (spot && Math.abs(y - (spot.y - item.size[1] / 2)) < 0.035) return { x, z, id }
      return
    }
  }
  function aim(afterDraw = false): Target | null {
    if (!afterDraw) aimRay()
    else ray.setFromCamera(pointer, camera)
    let target: Target | null
    if (player.held)
      target = { id: player.held.id, action: inspect ? 'carry' : placeAt() ? 'place' : 'inspect' }
    else if (player.seat) target = { id: player.seat, action: 'stand' }
    else {
      target = pick(world, scene, ray)
      if (target?.action === 'take') {
        const prop = world.props.find((q) => q.id === target?.id)!
        if (Math.hypot(prop.x - p.x, prop.z - p.z) > 1.65 || prop.y - player.y > 2.05) target = null
      }
    }
    if (target?.id !== last?.id || target?.action !== last?.action) {
      last = target
      options.onTarget?.(target)
    }
    return target
  }
  function inspectMode(value: boolean) {
    inspect = value
    if (!inspect) handYaw = handPitch = 0
    activeUntil = performance.now() + 500
  }
  function releaseItem(power: number) {
    if (!player.held || busy) return false
    const item = player.held
    const dir = camera.getWorldDirection(forwardDir).clone()
    const origin = props.get(item.id)!.position.clone()
    // Keep the release point on this side of a wall even with a large carry pose.
    const delta = origin.clone().sub(camera.position)
    if (delta.length() > 0.8) origin.copy(camera.position).addScaledVector(dir, 0.37)
    busy = true
    void ready()
      .then(() => {
        if (!disposed && player.held === item && physics?.launch(origin, dir, power)) {
          inspectMode(false)
          sync()
          activeUntil = performance.now() + 2300
        }
      })
      .finally(() => {
        busy = false
      })
    return true
  }
  function place() {
    const spot = placeAt(),
      item = player.held
    if (!spot || !item || busy) return false
    const mesh = props.get(item.id)!
    if (!world.place(spot.x, spot.z, spot.id)) return false
    releasePose = { mesh, from: mesh.position.clone(), angle: mesh.quaternion.clone(), t: 0 }
    inspectMode(false)
    sync()
    saves?.save()
    return true
  }
  function use() {
    if (disposed || busy || transition < 1 || releasePose) return false
    pose()
    const target = aim()
    if (!target) return false
    if (player.held) {
      if (target.action === 'place') {
        if (!place()) return false
      } else inspectMode(!inspect)
    } else if (target.action === 'take') {
      if (!world.take(target.id)) return false
      void ready()
    } else {
      fromX = p.x
      fromZ = p.z
      if (!world.toggle(target.id)) return false
      if (target.action === 'sit' || target.action === 'stand') {
        transition = 0
        seatFrom = yaw
        if (player.seat) {
          const o = plan.objects.find((o) => o.id === player.seat)!
          const heading = (o.yaw ?? 0) + 180
          seatYaw = yaw + T.MathUtils.euclideanModulo(heading - yaw + 180, 360) - 180
          yaw = seatYaw
        }
      } else {
        const hit = ray.intersectObjects(scene.children, true).find((h) => h.object.visible)
        if (hit) {
          reach.copy(hit.point)
          reachId = target.id
          reachUntil = performance.now() + (target.action === 'open' || target.action === 'close' ? 560 : 285)
        }
      }
    }
    sync()
    saves?.save()
    activeUntil = performance.now() + 780
    options.onUse?.(target)
    return true
  }
  function action(name: string) {
    if (disposed) return false
    if (name === 'activate') return !busy && systems.action()
    if (name === 'use') return use()
    if (name === 'reset') return saves?.reset() ?? false
    if (name === 'jump') return player.seat ? use() : world.jump()
    if (name === 'crouch') {
      crouchLock = !crouchLock
      return true
    }
    if (name === 'stand' && player.seat) return use()
    if (!player.held || busy) return false
    if (name === 'inspect') {
      inspectMode(!inspect)
      return true
    }
    if (name === 'place') {
      pose()
      aimRay()
      return place()
    }
    if (name === 'throw' || name === 'drop') return releaseItem(name === 'throw' ? 1 : 0)
    return false
  }
  function poseAt(x: number, z: number, heading: number, tilt: number) {
    if (disposed || !world.clear(x, z) || !Number.isFinite(heading + tilt)) return false
    player.seat = null
    transition = 1
    player.grounded = true
    player.vy = 0
    p.x = x
    p.z = z
    player.y = world.floorAt(x, z)
    yaw = heading
    pitch = T.MathUtils.clamp(tilt, -85, 85)
    pose()
    return true
  }

  const controller = new AbortController()
  const { signal } = controller
  let drag: { id: number; x: number; y: number; travel: number; focused: boolean } | undefined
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
        if (e.metaKey || e.altKey || (e.ctrlKey && e.key !== 'Control')) return
        const command = (
          {
            KeyE: 'use',
            KeyF: 'activate',
            KeyR: 'inspect',
            KeyG: 'place',
            KeyQ: 'drop',
            KeyP: 'throw',
            Space: 'jump',
          } as Record<string, string>
        )[e.code]
        if (command) {
          e.preventDefault()
          if (!e.repeat) {
            wake()
            action(command)
          }
        }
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
        wake()
        const focused = document.activeElement === canvas
        canvas.focus({ preventScroll: true })
        if (locked()) {
          use()
          return
        }
        drag = { focused, id: e.pointerId, x: e.clientX, y: e.clientY, travel: 0 }
        // Capture and pointer lock are mutually exclusive. If lock is denied,
        // drag still works while the pointer is over the viewport.
        if (e.pointerType === 'mouse' && canvas.requestPointerLock) {
          try {
            const pending = canvas.requestPointerLock()
            pending?.catch(() => {})
          } catch {
            /* Fallback to dragging and focused clicks in restricted frames. */
          }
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
        const tap = drag.travel < 5 && !locked() && (drag.focused || e.pointerType !== 'mouse')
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
  function resize() {
    if (disposed) return
    const w = Math.max(container.clientWidth, 1),
      h = Math.max(container.clientHeight, 1)
    const budget = config.quality === 'low' ? 0.65 : config.quality === 'medium' ? 0.84 : 1
    const ratio =
      budget *
      renderScale(
        w,
        h,
        window.devicePixelRatio || 1,
        touch,
        renderer.capabilities.maxTextureSize,
        resolution === 'native' && config.quality === 'high',
      )
    if (canvas.width !== Math.floor(w * ratio) || canvas.height !== Math.floor(h * ratio))
      renderer.setDrawingBufferSize(w, h, ratio)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()
  let frame = 0,
    prev = 0,
    scan = 0,
    fps = 0,
    lastSave = 0
  const key = (name: string) => Number(keys.has(name))
  function tick(now: number) {
    if (disposed || document.hidden) return
    frame = requestAnimationFrame(tick)
    const active =
      now < activeUntil || keys.size > 0 || forward !== 0 || right !== 0 || !player.grounded || transition < 1
    if (!clock(now, active)) return
    const elapsed = prev ? Math.max(0, (now - prev) / 1000) : 0
    const dt = Math.min(0.06, elapsed)
    if (elapsed > 0) fps = fps ? T.MathUtils.damp(fps, 1 / elapsed, 3, elapsed) : 1 / elapsed
    prev = now
    if (mode === 'auto') {
      const tier = adaptive.sample(elapsed, active)
      if (tier !== config.quality) {
        config.quality = tier
        resize()
      }
    }
    const f = key('KeyW') - key('KeyS'),
      s = key('KeyD') - key('KeyA')
    const crouching = crouchLock || keys.has('KeyC') || keys.has('ControlLeft') || keys.has('ControlRight')
    const rate =
      (crouching ? 0.55 : 1) * (player.held && player.held.mass > 4 ? 0.71 : 1) * (1 - player.squeeze * 0.25)
    const speed = (key('ShiftLeft') || key('ShiftRight') ? 3.15 : 1.75) / Math.max(1, Math.hypot(f, s))
    const z = (forward + f * speed) * rate,
      x = (right + s * speed) * rate
    const sin = Math.sin(yaw * rad),
      cos = Math.cos(yaw * rad)
    world.update(dt)
    if (transition === 1) world.move((x * cos + z * sin) * dt, (x * sin - z * cos) * dt)
    world.integrate(dt, crouching)
    physics?.step(elapsed)
    sync()
    pose(dt)
    animate(dt, camera)
    systems.step(dt, camera, config.muted, config.volume)
    effects.update(dt, config)
    effects.render(options.portals===false?undefined:portal)
    systems.afterRender(canvas)
    if (options.onTarget && now >= scan) {
      scan = now + (active ? 66 : 170)
      aim(true)
    }
    if (now - lastSave > 450) {
      saves?.save()
      lastSave = now
    }
  }
  function visibility() {
    reset()
    cancelAnimationFrame(frame)
    prev = 0
    if (document.hidden) {
      effects.pause()
      saves?.save()
    } else frame = requestAnimationFrame(tick)
  }
  document.addEventListener('visibilitychange', visibility, { signal })
  window.addEventListener('pagehide', () => saves?.save(), { signal })
  visibility()
  function dispose() {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(frame)
    saves?.save()
    controller.abort()
    observer.disconnect()
    if (locked()) document.exitPointerLock()
    releaseLighting(scene,renderer)
    physics?.dispose()
    systems.dispose()
    avatar.dispose()
    effects.dispose()
    release(scene)
    const gl = renderer.getContext()
    const releaseContext = gl.isContextLost() ? null : gl.getExtension('WEBGL_lose_context')
    renderer.dispose()
    // mount owns both the canvas and its context. Dropping the node alone leaves
    // old contexts alive long enough to evict a different scene in Chromium.
    releaseContext?.loseContext()
    canvas.remove()
  }
  function stats() {
    const { calls, triangles } = renderer.info.render
    const { textures, geometries } = renderer.info.memory
    return {
      fps,
      quality: config.quality,
      calls,
      triangles,
      textures,
      geometries,
      hidden: portal.count,
      width: canvas.width,
      height: canvas.height,
    }
  }
  function canTravel() {
    return !disposed && !busy && !releasePose && !inspect && !player.held && !player.seat &&
      player.grounded && transition === 1 && performance.now() >= reachUntil
  }
  return { scene, camera, renderer, world, move, look, use, dispose, poseAt, action, configure, stats, canTravel }
}
