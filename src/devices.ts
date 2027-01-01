import * as T from 'three'
import type { World } from './world.js'
import { supportAt } from './devicesState.js'
import { kitchen } from './devicesKitchen.js'
import { book, bookPages, candle, cameraScreen, equipment, photoBuffer, shards } from './devicesMedia.js'

function foley() {
  let context: AudioContext | undefined,
    buffer: AudioBuffer | undefined,
    muted = true
  function hit(frequency: number, length: number, strength: number, pan = 0) {
    if (muted || typeof AudioContext === 'undefined') return
    try {
      const audio = (context ??= new AudioContext())
      if (audio.state === 'suspended') void audio.resume().catch(() => {})
      if (!buffer) {
        buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate)
        const data = buffer.getChannelData(0)
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      }
      const noise = audio.createBufferSource(),
        filter = audio.createBiquadFilter(),
        level = audio.createGain()
      const stereo = audio.createStereoPanner()
      noise.buffer = buffer
      filter.type = 'bandpass'
      filter.Q.value = 1.27
      const start = audio.currentTime
      filter.frequency.setValueAtTime(frequency, start)
      filter.frequency.exponentialRampToValueAtTime(frequency * 0.46, start + length)
      level.gain.setValueAtTime(0.0001, start)
      level.gain.exponentialRampToValueAtTime(strength, start + 0.006)
      level.gain.exponentialRampToValueAtTime(0.0001, start + length)
      stereo.pan.value = pan
      noise.connect(filter).connect(level).connect(stereo).connect(audio.destination)
      noise.start(start, Math.random() * 0.32, length + 0.01)
      noise.onended = () => {
        noise.disconnect()
        filter.disconnect()
        level.disconnect()
        stereo.disconnect()
      }
    } catch {
      muted = true
    }
  }
  return {
    hit,
    mute(value: boolean) {
      muted = value
    },
    dispose() {
      if (context) void context.close().catch(() => {})
    },
  }
}

export type DeviceEvent =
  | { type: 'power'; id: string; active: boolean }
  | { type: 'photo'; id: string; count: number; image: HTMLCanvasElement }
  | { type: 'shatter'; id: string }
  | { type: 'use'; id: string }
export type DevicePlugin = (ctx: { scene: T.Scene; world: World; notify: (message: string) => void }) => {
  event?: (event: DeviceEvent) => void
  step?: (dt: number, camera: T.Camera) => void
  dispose?: () => void
}

// Plugins are explicit local code. A plan can select capabilities, never import scripts.
export function devices(
  scene: T.Scene,
  world: World,
  props: Map<string, T.Group>,
  notify: (text: string) => void,
  plugins: DevicePlugin[] = [],
) {
  const extensions = plugins.map((mount) => mount({ scene, world, notify }))
  const { stations, things } = world.devices
  if (!stations.size && !things.size && !extensions.length)
    return {
      action: () => false,
      step: (_: number, _camera: T.Camera, _muted: boolean) => {},
      afterRender: (_: HTMLCanvasElement) => {},
      dispose: () => {},
    }
  const emit = (event: DeviceEvent) => {
    for (const ext of extensions) ext.event?.(event)
  }
  const photo = photoBuffer(),
    audio = foley()
  const fluid = kitchen(scene, world, props, () => audio.hit(1260 + Math.random() * 770, 0.153, 0.102))
  const updates: ((dt: number, time: number, camera: T.Camera) => void)[] = []
  const ru = typeof navigator === 'undefined' || navigator.language.startsWith('ru')
  const text = (ruText: string, enText: string) => (ru ? ruText : enText)
  let time = 0,
    last = '',
    pending = '',
    prepared = false
  const hidden: T.Object3D[] = []
  const restore = () => {
    for (const node of hidden) node.visible = true
    hidden.length = 0
    prepared = false
  }
  for (const s of stations.values()) {
    const mesh = scene.children.find((n) => n.userData.furniture === s.o.id)
    if (!(mesh instanceof T.Group)) continue
    const update = equipment(mesh, s, photo)
    let previous = s.active
    update(0)
    updates.push((dt, t, camera) => {
      if (previous !== s.active) {
        previous = s.active
        audio.hit(s.kind === 'fridge' ? 420 : 2070, s.kind === 'fridge' ? 0.31 : 0.092, 0.23)
        emit({ type: 'power', id: s.o.id, active: s.active })
        if (s.kind === 'fridge' && s.active)
          notify(
            text(
              'Поднесите кружку и нажмите F, чтобы набрать воды.',
              'Bring a cup close and press F to fill it.',
            ),
          )
      }
      update(t)
    })
  }
  for (const p of world.props) {
    const t = things.get(p.id),
      g = props.get(p.id)
    if (!t || !g) continue
    const keys = p.components!
    const leaf = keys.Readable && book(g, p, t)
    const light = keys.Flammable && candle(g, p, t)
    const lcd = p.kind === 'camera' && keys.Powered && cameraScreen(g, p, t, photo)
    const powered =
      keys.Powered && p.kind !== 'camera'
        ? new T.Mesh(
            new T.SphereGeometry(Math.min(...p.size) * 0.04, 8, 6),
            new T.MeshBasicMaterial({ color: '#78f09a' }),
          )
        : null
    if (powered) {
      powered.position.set(p.size[0] * 0.22, p.size[1] * 0.507, p.size[2] * 0.214)
      g.add(powered)
    }
    const restoredBroken = t.broken
    let debris: ReturnType<typeof shards> | undefined
    updates.push((dt, clock, camera) => {
      if (t.broken) {
        g.visible = !t.cleared
        if (t.cleared) return
        if (!debris) {
          debris = shards(g, p)
          if (!restoredBroken) {
            audio.hit(6030, 0.47, 0.42)
            audio.hit(1290, 0.2, 0.27)
            emit({ type: 'shatter', id: p.id })
            notify(
              text(
                'Предмет разбился. Наведите точку и нажмите E, чтобы собрать осколки.',
                'Broken. Aim at the shards and use E to sweep up.',
              ),
            )
          }
        }
        const y = supportAt(world, p.x, p.y, p.z)
        g.position.y = p.y = Math.max(y, p.y - dt * 3)
        g.quaternion.identity()
        debris(dt, !restoredBroken)
        return
      }
      if (typeof leaf === 'function') leaf()
      if (typeof lcd === 'function') lcd(clock)
      if (powered) powered.visible = t.powered
      if (typeof light === 'function') {
        if (t.lit) {
          const interval = Math.floor(t.wax * 120)
          t.wax = Math.max(0, t.wax - dt / 1800)
          if (Math.floor(t.wax * 120) !== interval) world.dirty()
          if (t.wax === 0 || g.quaternion.x ** 2 + g.quaternion.z ** 2 > 0.26 || p.moving) {
            t.lit = false
            world.dirty()
          }
        }
        light(clock)
      }
    })
  }

  function action() {
    const p = world.player.held
    if (!p || pending) return false
    const t = things.get(p.id)
    if (!t || t.broken) return false
    const keys = p.components!
    if (t.capacity) {
      const dispenser = [...stations.values()].find((s) => {
        if (!s.active || !['fridge', 'coffee'].includes(s.kind)) return false
        const group = props.get(p.id)!
        const [x, z] = s.o.at
        const reach = 0.62 + s.o.size[2] * 0.5
        return Math.hypot(group.position.x - x, group.position.z - z) < reach
      })
      if (t.sealed) {
        t.sealed = false
        notify(text('Крышка снята. R и движение мыши, чтобы налить.', 'Cap off. Use R and rotate to pour.'))
        audio.hit(2630, 0.15, 0.23)
      } else if (dispenser) {
        const coffee = dispenser.kind === 'coffee'
        t.amount = t.capacity
        t.color = coffee ? 0x552719 : 0xc2e0ef
        t.water = !coffee
        audio.hit(850, 0.43, 0.28)
        notify(text('Наполнено · ', 'Filled · ') + Math.round(t.amount) + text(' мл', ' ml'))
      } else {
        const sip = Math.min(46, t.amount)
        t.amount -= sip
        if (sip > 0) audio.hit(605, 0.29, 0.26)
        notify(
          t.amount > 0
            ? text('Осталось ', 'Remaining ') + Math.round(t.amount) + text(' мл', ' ml')
            : text(
                'Пусто. Воду можно набрать у открытого холодильника.',
                'Empty. Refill at the open fridge.',
              ),
        )
      }
    } else if (keys.Readable) {
      const count = bookPages(t).length
      t.page = (t.page + 1) % (count + 1)
      audio.hit(7400, 0.21, 0.115)
      notify(t.page ? text('Страница ', 'Page ') + t.page + ' / ' + count : text('Обложка', 'Cover'))
    } else if (keys.Flammable) {
      if (t.wax <= 0) return false
      t.lit = !t.lit
      audio.hit(t.lit ? 4230 : 980, 0.2, 0.13)
      notify(t.lit ? text('Свеча зажжена', 'Candle lit') : text('Свеча погашена', 'Candle out'))
    } else if (keys.Powered && p.kind === 'camera') {
      pending = p.id
      audio.hit(5300, 0.087, 0.24)
      audio.hit(615, 0.143, 0.32)
    } else if (keys.Powered) {
      t.powered = !t.powered
      audio.hit(2130, 0.078, 0.19)
      emit({ type: 'power', id: p.id, active: t.powered })
    } else return false
    world.dirty()
    emit({ type: 'use', id: p.id })
    return true
  }
  function step(dt: number, camera: T.Camera, muted: boolean, volume = true) {
    dt = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0
    time += dt
    audio.mute(muted)
    const held = world.player.held
    if (last !== (held?.id ?? '')) {
      last = held?.id ?? ''
      const t = things.get(last)
      if (held && t)
        notify(
          'F · ' +
            (t.capacity
              ? t.sealed
                ? text('Открыть бутылку', 'Uncap bottle')
                : text('Выпить · R и наклон для переливания', 'Sip · R and tilt to pour')
              : held.components?.Flammable
                ? text('Зажечь или погасить', 'Toggle flame')
                : held.components?.Readable
                  ? text('Листать · R для осмотра', 'Turn page · R to inspect')
                  : held.kind === 'camera'
                    ? text('Сделать кадр · показ на ТВ', 'Take photo · see it on TV')
                    : text('Включить', 'Power')),
        )
    }
    fluid?.update(dt, camera, volume)
    for (const update of updates) update(dt, time, camera)
    for (const ext of extensions) ext.step?.(dt, camera)
    if (pending && !prepared) {
      for (const g of [scene.getObjectByName('loft5.body'), props.get(pending)]) {
        if (!g?.visible) continue
        hidden.push(g)
        g.visible = false
      }
      prepared = true
    }
  }
  function afterRender(canvas: HTMLCanvasElement) {
    if (!prepared) return
    try {
      if (!photo.capture(canvas)) throw Error('capture unavailable')
      const t = things.get(pending)!
      t.shots++
      t.powered = true
      world.dirty()
      emit({ type: 'photo', id: pending, count: t.shots, image: photo.texture!.image as HTMLCanvasElement })
      notify(text('Кадр на дисплее. Включите телевизор для просмотра.', 'Captured. Turn on the TV to view.'))
    } catch {
      notify(text('Снимок недоступен', 'Photo unavailable'))
    } finally {
      restore()
      pending = ''
    }
  }
  return {
    action,
    step,
    afterRender,
    dispose() {
      restore()
      for (const ext of extensions) ext.dispose?.()
      fluid?.dispose()
      photo.dispose()
      audio.dispose()
    },
  }
}
