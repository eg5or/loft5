import { mount } from '../src/index.js'
import type { Plan, Runtime, Target } from '../src/types.js'
import apartment from './apartment.json'
import studio from './studio.json'
import { dress } from './dress.js'

const get = (id: string) => document.getElementById(id)!
const plans = { apartment: apartment as Plan, studio: studio as Plan }
type Scene = keyof typeof plans
const stage = get('stage')
const map = get('map') as HTMLCanvasElement
const ctx = map.getContext('2d')!
const roomNames: Record<string, [string, string]> = {
  lounge: ['Living room', 'Гостиная'],
  study: ['Study', 'Кабинет'],
  dining: ['Dining room', 'Столовая'],
  studio: ['Studio', 'Студия'],
  library: ['Library', 'Библиотека'],
}
const verbs = {
  open: ['Open door', 'Открыть дверь'],
  close: ['Close door', 'Закрыть дверь'],
  on: ['Turn light on', 'Включить свет'],
  off: ['Turn light off', 'Выключить свет'],
}
let lang = navigator.language.startsWith('ru') ? 1 : 0
let app: Runtime | undefined
let scene: Scene = 'apartment'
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
}

function localize() {
  const ru = lang === 1
  document.documentElement.lang = ru ? 'ru' : 'en'
  get('language').textContent = ru ? 'EN' : 'RU'
  get('language').title = ru ? 'English' : 'Русский'
  get('reset').title = ru ? 'Вернуться ко входу' : 'Reset view'
  get('reset').setAttribute('aria-label', get('reset').title)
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
  labelAction(target)
  lastRoom = ''
}

function paint() {
  if (!app) return
  frame = requestAnimationFrame(paint)
  const p = plans[scene]
  const { x, z } = app.camera.position
  const yaw = app.camera.rotation.y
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
  lastRoom = ''
  labelAction(null)
  for (const id of Object.keys(plans)) get(id).setAttribute('aria-pressed', String(id === scene))
  get('error').hidden = true
  try {
    app = mount(stage, plans[scene], { onTarget: labelAction })
    app.renderer.domElement.setAttribute('aria-describedby', 'keys')
    app.renderer.shadowMap.enabled = true
    dress(app.scene, plans[scene])
    paint()
  } catch (e) {
    get('error').hidden = false
    get('error').textContent = lang
      ? 'Проверьте поддержку WebGL 2 и обновите страницу.'
      : 'Please check WebGL 2 support and reload.'
    console.error(e)
  }
}

get('apartment').onclick = () => show('apartment')
get('studio').onclick = () => show('studio')
get('reset').onclick = () => show(scene)
get('action').onclick = () => app?.use()
get('language').onclick = () => {
  lang = 1 - lang
  localize()
}
document.addEventListener('pointerlockchange', localize)
localize()
show(scene)
