import { mount, printJob } from '../src/index.js'
import type { Plan, Runtime, Target } from '../src/types.js'
import apartment from './apartment.json'
import residence from './residence.json'
import atelier from './atelier.json'
import studio from './studio.json'
import { dress } from './dress.js'

const get = (id: string) => document.getElementById(id)!
const plans = {
  atelier: atelier as Plan,
  residence: residence as Plan,
  apartment: apartment as Plan,
  studio: studio as Plan,
}
type Scene = keyof typeof plans
const stage = get('stage')
const touch = matchMedia('(pointer:coarse)')
const map = get('map') as HTMLCanvasElement
const ctx = map.getContext('2d')!
const roomNames: Record<string, [string, string]> = {
  living: ['Living & kitchen', 'Кухня-гостиная'],
  loggia: ['Loggia', 'Лоджия'],
  bedroom: ['Bedroom', 'Спальня'],
  dressing: ['Wardrobe', 'Гардеробная'],
  office: ['Home office', 'Кабинет'],
  hall: ['Entrance', 'Прихожая'],
  bath: ['Bathroom', 'Ванная'],
  lounge: ['Living room', 'Гостиная'],
  study: ['Study', 'Кабинет'],
  dining: ['Dining room', 'Столовая'],
  salon: ['Lounge', 'Зал'],
  nook: ['Bedroom', 'Спальня'],
  workshop: ['Workshop', 'Мастерская'],
  sunroom: ['Sunroom', 'Лоджия'],
  studio: ['Studio', 'Студия'],
  library: ['Library', 'Библиотека'],
}
const verbs = {
  sit: ['Sit down', 'Сесть'],
  stand: ['Stand up', 'Встать'],
  take: ['Pick up', 'Взять'],
  inspect: ['Examine', 'Осмотреть'],
  carry: ['Carry', 'Нести'],
  place: ['Place', 'Поставить'],
  open: ['Open', 'Открыть'],
  close: ['Close', 'Закрыть'],
  on: ['Turn light on', 'Включить свет'],
  off: ['Turn light off', 'Выключить свет'],
}
let lang = navigator.language.startsWith('ru') ? 1 : 0
let app: Runtime | undefined
const initialHour = (scene: Scene) => scene === 'residence' ? 18.5 : scene === 'studio' ? 19 : 15.5
let scene: Scene = 'residence'
let target: Target | null = null
let lastRoom = ''
let frame = 0
let px = NaN,
  pz = NaN,
  angle = NaN

function labelAction(t: Target | null) {
  target = t
  get('action').hidden = !t
  get('action').textContent = t ? verbs[t.action][lang] : ''
  shortcuts()
}

function localize() {
  const ru = lang === 1
  document.documentElement.lang = ru ? 'ru' : 'en'
  get('language').textContent = ru ? 'EN' : 'RU'
  get('language').title = ru ? 'English' : 'Русский'
  get('reset').title = ru ? 'Вернуться ко входу' : 'Reset view'
  get('reset').setAttribute('aria-label', get('reset').title)
  get('atelier').textContent = ru ? 'Ателье' : 'Atelier'
  get('apartment').textContent = ru ? 'Квартира' : 'Apartment'
  get('studio').textContent = ru ? 'Студия' : 'Studio'
  const locked = Boolean(document.pointerLockElement)
  const controls = [
    ['WASD', ru ? 'Идти' : 'Move'],
    [
      locked ? 'Esc' : ru ? 'Клик' : 'Click',
      locked ? (ru ? 'Курсор' : 'Release mouse') : ru ? 'Обзор' : 'Look around',
    ],
    ['E', ru ? 'Действие' : 'Use'],
  ]
  get('keys').replaceChildren(
    ...controls.map(([key, text]) => {
      const row = document.createElement('span')
      const button = document.createElement('kbd')
      button.textContent = key
      row.append(button, text)
      return row
    }),
  )
  settings()
  labelAction(target)
  lastRoom = ''
}

let nextMeter=0
function paint() {
  if (!app) return
  frame = requestAnimationFrame(paint)
  const p = app.world.plan
  const { x, z } = app.camera.position
  const yaw = app.camera.rotation.y
  if (scene === 'atelier') get('print').hidden = !app.world.devices.stations.get('press')?.active
  if (!get('settings').hidden && performance.now()>nextMeter) {
    nextMeter=performance.now()+350
    const info = get('frameSize')
    if (info) {
      const stats = app.stats(),
        txt = stats.width + ' × ' + stats.height + '  ·  ' + Math.round(stats.fps) + ' FPS'
      if (info.textContent !== txt) info.textContent = txt
    }
  }
  if (lastRoom && x === px && z === pz && angle === yaw) return
  px = x
  pz = z
  angle = yaw
  const current = p.rooms.findIndex(
    (r) => x >= r.at[0] && z >= r.at[1] && x < r.at[0] + r.size[0] && z < r.at[1] + r.size[1],
  )
  const room = p.rooms[current]
  if (room && room.id !== lastRoom) {
    lastRoom = room.id
    get('room').textContent = roomNames[room.id]?.[lang] ?? room.id
    get('counter').textContent =
      '0' +
      (current + 1) +
      ' / 0' +
      p.rooms.length +
      '   ·   ' +
      (room.size[0] * room.size[1]).toFixed(1) +
      (lang ? ' М²' : ' M²')
  }
  ctx.clearRect(0, 0, map.width, map.height)
  const minX = Math.min(...p.rooms.map((r) => r.at[0]))
  const minZ = Math.min(...p.rooms.map((r) => r.at[1]))
  const width = Math.max(...p.rooms.map((r) => r.at[0] + r.size[0])) - minX
  const height = Math.max(...p.rooms.map((r) => r.at[1] + r.size[1])) - minZ
  const s = Math.min(344 / width, 254 / height)
  ctx.save()
  ctx.translate(350 - (minX + width) * s, 260 - (minZ + height) * s)
  ctx.lineWidth = 3
  p.rooms.forEach((r, i) => {
    const args: [number, number, number, number] = [r.at[0] * s, r.at[1] * s, r.size[0] * s, r.size[1] * s]
    ctx.fillStyle = current === i ? '#644527cc' : '#1a1b1b94'
    ctx.strokeStyle = '#ffffffbe'
    ctx.fillRect(...args)
    ctx.strokeRect(...args)
  })
  ctx.fillStyle = '#ffffff65'
  for (const o of p.objects) {
    const swap = o.yaw === 90 || o.yaw === 270
    const w = o.size[swap ? 2 : 0],
      d = o.size[swap ? 0 : 2]
    ctx.fillRect((o.at[0] - w / 2) * s, (o.at[1] - d / 2) * s, w * s, d * s)
  }
  for (const d of p.doors) {
    const a = p.rooms.find((r) => r.id === d.between[0])!
    const onX = d.at[0] === a.at[0] || d.at[0] === a.at[0] + a.size[0]
    const w = onX ? 7 : d.width * s,
      h = onX ? d.width * s : 7
    ctx.fillStyle = '#ffcb74'
    ctx.fillRect(d.at[0] * s - w / 2, d.at[1] * s - h / 2, w, h)
  }
  ctx.translate(x * s, z * s)
  ctx.rotate(-app.camera.rotation.y)
  ctx.beginPath()
  ctx.arc(0, 0, 45, -2.16, -0.98)
  ctx.lineTo(0, 0)
  ctx.fillStyle = '#ffcb748f'
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, 0, 9, 0, Math.PI * 2)
  ctx.fillStyle = '#ffc65e'
  ctx.strokeStyle = '#fff9eb'
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

const stick = get('stick')
const thumb = stick.firstElementChild as HTMLElement
let joystick: number | undefined
function release() {
  joystick = undefined
  thumb.style.transform = ''
  app?.move(0, 0)
}
function drag(e: PointerEvent) {
  if (joystick !== e.pointerId) return
  const box = stick.getBoundingClientRect()
  const x = e.clientX - box.x - box.width / 2
  const z = e.clientY - box.y - box.height / 2
  const d = Math.max(32, Math.hypot(x, z))
  thumb.style.transform = 'translate(' + (32 * x) / d + 'px,' + (32 * z) / d + 'px)'
  app?.move((-2.2 * z) / d, (2.2 * x) / d)
}
stick.onpointerdown = (e) => {
  if (joystick !== undefined) return
  stick.setPointerCapture(e.pointerId)
  joystick = e.pointerId
  drag(e)
}
stick.onpointermove = drag
stick.onlostpointercapture = (e) => {
  if (e.pointerId === joystick) release()
}
window.addEventListener('blur', release)

function show(next: Scene) {
  release()
  cancelAnimationFrame(frame)
  app?.dispose()
  app = undefined
  scene = next
  get('print').hidden = true
  lastRoom = ''
  labelAction(null)
  for (const id of Object.keys(plans)) get(id).setAttribute('aria-pressed', String(id === scene))
  get('error').hidden = true
  try {
    app = mount(stage, plans[scene], {
      onTarget: labelAction,
      onMessage: notify,
      plugins:
        scene === 'atelier'
          ? [
              printJob('press', 45, (p) => {
                get('print').textContent = (lang ? 'Печать ' : 'Printing ') + Math.round(p * 100) + '%'
                get('print').hidden = false
              }),
            ]
          : [],
      ...environment(),
      hour: hour ?? initialHour(scene),
    })
    app.renderer.domElement.setAttribute('aria-describedby', 'keys')
    app.renderer.shadowMap.enabled = true
    if (plans[scene].style !== 'residence') dress(app.scene, plans[scene])
    settings()
    shortcuts()
    paint()
  } catch (e) {
    get('error').hidden = false
    get('error').textContent = lang
      ? 'Проверьте поддержку WebGL 2 и обновите страницу.'
      : 'Please check WebGL 2 support and reload.'
    console.error(e)
  }
}

get('atelier').onclick = () => show('atelier')
get('residence').onclick = () => show('residence')
get('apartment').onclick = () => show('apartment')
get('studio').onclick = () => show('studio')
get('reset').onclick = () => show(scene)
get('action').onclick = () => app?.use()
get('language').onclick = () => {
  lang = 1 - lang
  localize()
}
document.addEventListener('pointerlockchange', localize)

let hour: number | undefined
let resolution: 'balanced' | 'native' = 'balanced'
let quality: 'auto' | 'high' | 'medium' | 'low' = 'auto',
  weather: 'clear' | 'rain' | 'snow' = 'clear',
  muted = true
function environment() {
  return { quality, weather, muted, resolution }
}
function text(en: string, ru: string) {
  return lang ? ru : en
}
let timer = 0
function notify(msg: string) {
  const n = get('message')
  n.textContent =
    msg === 'storage'
      ? text('Saving unavailable', 'Сохранение недоступно')
      : msg === 'physics'
        ? text('Physics could not start', 'Физика недоступна')
        : msg
  n.hidden = false
  clearTimeout(timer)
  timer = window.setTimeout(() => (n.hidden = true), 2900)
}
function button(parent: HTMLElement, label: string, fn: () => void) {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = label
  b.onclick = fn
  parent.append(b)
  return b
}
function shortcuts() {
  const root = get('shortcuts')
  root.replaceChildren()
  const held = app?.world.player.held
  const actions = held
    ? [
        ['inspect', text('R · Inspect', 'R · Осмотр')],
        ['drop', text('Q · Drop', 'Q · Уронить')],
        ['throw', text('P · Throw', 'P · Бросить')],
      ]
    : [
        ['crouch', text('Crouch', 'Присесть')],
        ['jump', text('Jump', 'Прыжок')],
      ]
  if (held && app?.world.devices.things.has(held.id)) {
    const command = {
      mug: text('Drink', 'Выпить'),
      bottle: text('Cap', 'Крышка'),
      book: text('Turn page', 'Листать'),
      camera: text('Photo', 'Снять'),
      box: text('Flame', 'Огонь'),
      crate: '',
    }[held.kind]
    if (command) actions.unshift(['activate', 'F · ' + command])
  }
  root.classList.toggle('carrying', !!held)
  for (const [cmd, label] of actions) {
    button(root, touch.matches ? label.replace(/^[FRQP] · /, '') : label, () => app?.action(cmd)).className =
      'plate'
  }
}
function settings() {
  const root = get('settings')
  root.replaceChildren()
  const title = document.createElement('strong')
  title.textContent = text('Room settings', 'Настройки комнаты')
  root.append(title)
  const meter = document.createElement('small')
  meter.id = 'frameSize'
  root.append(meter)
  const opts = get('options')
  opts.setAttribute('aria-label', title.textContent)
  const t = document.createElement('label')
  const h = hour ?? initialHour(scene)
  const fmt = (hour: number) => String(Math.floor(hour)).padStart(2, '0') + ':' + (hour % 1 ? '30' : '00')
  const caption = document.createElement('span')
  caption.textContent = text('Time · ', 'Время · ') + fmt(h)
  const range = document.createElement('input')
  range.type = 'range'
  range.min = '0'
  range.max = '23.5'
  range.step = '.5'
  range.value = String(h)
  range.oninput = () => {
    hour = Number(range.value)
    caption.textContent = text('Time · ', 'Время · ') + fmt(hour)
    app?.configure({ hour })
  }
  t.append(caption, range)
  root.append(t)
  function choices<T extends string>(current: T, list: [T, string][], fn: (v: T) => void) {
    const row = document.createElement('div')
    for (const [v, label] of list)
      button(row, label, () => {
        fn(v)
        for (const b of row.children) b.setAttribute('aria-pressed', String(b.textContent === label))
      }).setAttribute('aria-pressed', String(v === current))
    root.append(row)
  }
  choices<typeof weather>(
    weather,
    [
      ['clear', text('Clear', 'Ясно')],
      ['rain', text('Rain', 'Дождь')],
      ['snow', text('Snow', 'Снег')],
    ],
    (v) => {
      weather = v
      app?.configure({ weather })
    },
  )
  choices<typeof quality>(
    quality,
    [
      ['auto', text('Auto', 'Авто')],
      ['low', text('Low', 'Эко')],
      ['medium', text('Med', 'Сред.')],
      ['high', text('High', 'Макс.')],
    ],
    (v) => {
      quality = v
      app?.configure({ quality })
    },
  )
  if (!touch.matches) {
    choices<typeof resolution>(
      resolution,
      [
        ['balanced', text('Up to 1080p', 'До 1080p')],
        ['native', text('Up to 4K · High', 'До 4K · Макс.')],
      ],
      (v) => {
        resolution = v
        app?.configure({ resolution })
      },
    )
  }
  const sound = button(root, '', () => {
    muted = !muted
    app?.configure({ muted })
    sound.textContent = soundLabel()
  })
  function soundLabel() {
    return muted ? text('Enable sound', 'Включить звук') : text('Mute', 'Выключить звук')
  }
  sound.textContent = soundLabel()
  const info = document.createElement('small')
  info.textContent = touch.matches
    ? text(
        'Move with the left pad. Swipe to look or turn an object. Aim the dot and tap to use.',
        'Идите с помощью круга слева. Проведите пальцем для обзора или поворота предмета. Наведите точку и коснитесь экрана для действия.',
      )
    : text(
        'C / Ctrl · crouch   Space · jump   E · action   F · use held item   R · inspect   G · place   Q · drop   P · throw',
        'C / Ctrl · присесть   Пробел · прыжок   E · действие   F · использовать в руках   R · осмотреть   G · поставить   Q · уронить   P · бросить',
      )
  root.append(info)
  button(root, text('Restore original layout', 'Вернуть предметы на места'), () => {
    if (
      !confirm(
        text(
          'Reset this room, including lamps, doors and all items?',
          'Сбросить свет, двери и предметы в этой сцене?',
        ),
      )
    )
      return
    const saved = app?.action('reset')
    show(scene)
    if (!saved) notify('storage')
    closeSettings()
  })
}
function closeSettings() {
  get('settings').hidden = true
  get('options').setAttribute('aria-expanded', 'false')
}
get('options').onclick = () => {
  const next = !get('settings').hidden
  get('settings').hidden = next
  get('options').setAttribute('aria-expanded', String(!next))
}
stage.addEventListener('pointerdown', closeSettings, true)
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') closeSettings()
})
localize()
show(scene)
