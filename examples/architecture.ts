import * as T from 'three'
import { mount } from '../src/runtime.js'
import plan from './architecture.json'

document.documentElement.lang = 'ru'
document.title = 'LOFT5 · Второй свет'
document.body.innerHTML =
  '<main id="gallery"></main>' +
  String.raw`
<style>
*{box-sizing:border-box}html,body,#gallery{width:100%;height:100%;margin:0;overflow:hidden;background:#584433}
body{font:14px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#fff9ed;user-select:none;touch-action:none}
canvas{outline:none}#hud{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,#100e0966,transparent 21%,transparent 78%,#100e096e);text-shadow:0 1px 5px #17110980}
header,footer{position:absolute;display:flex;align-items:center;justify-content:space-between;gap:12px;left:max(4vw,env(safe-area-inset-left));right:max(4vw,env(safe-area-inset-right))}
header{top:max(4vh,env(safe-area-inset-top))}footer{bottom:max(4vh,env(safe-area-inset-bottom))}
#mark{letter-spacing:-.7px;font-size:17px;font-weight:650}#mark b{color:#ffd69a}h1{font:normal clamp(26px,3vw,46px) Georgia,serif;letter-spacing:-.04em;margin:4px 0}
button,nav,.pill{pointer-events:auto;font:inherit;color:inherit;cursor:pointer;background:#261b14bb;border:1px solid #fff4;backdrop-filter:blur(15px);border-radius:24px;padding:12px 18px}
nav{display:flex;padding:4px;gap:1px;flex-shrink:0}nav button{padding:9px 16px;background:none;border:0;backdrop-filter:none}
button:hover,button:focus-visible{background:#fffae43a}nav button[aria-pressed=true],#ride{color:#332317;background:#fff2d6}
#dot{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:5px;height:5px;border-radius:100%;background:#fff;box-shadow:0 0 3px #241205}
#message{position:absolute;bottom:15%;left:50%;transform:translateX(-50%);text-align:center;min-width:40%;pointer-events:none}
#ride{margin-left:8px}#message span:empty{display:none}.pill{display:inline-block}small,#floor{font-size:13px;font-variant-numeric:tabular-nums}
#stick{display:none;pointer-events:auto;border:1px solid #fff9;border-radius:50%;width:92px;height:92px;background:#31262250;position:relative;touch-action:none}
#stick b{border-radius:50%;width:40px;height:40px;background:#fff9ed75;position:absolute;left:25px;top:25px}
@media(pointer:coarse),(max-width:760px){#stick{display:block}small{display:none}header{flex-wrap:wrap;align-items:start;gap:6px}nav button{padding:10px;font-size:13px}#floor{font-size:12px}#message{bottom:22%;width:90%}#message button{font-size:12px}#time{font-size:12px}}
@media(max-width:550px){header{display:grid;grid-template-columns:1fr auto}nav{grid-row:2;grid-column:span 2}#time{align-self:center}}
@media(max-height:500px){header{top:12px}footer{bottom:12px}h1{display:none}}
</style>
<div id="hud">
 <header><div><div id="mark">LOFT<b>5</b>　/　02</div><h1>Второй свет</h1></div>
 <nav aria-label="Ракурсы"><button>Гостиная</button><button>Арка</button><button>Галерея</button><button>Лифт</button></nav>
 <button id="time">День ◐</button></header>
 <div id="dot"></div><div id="message"><span class="pill" hidden></span><button hidden id="ride"></button></div>
 <footer><div id="stick" role="group" aria-label="Ходьба"><b></b></div><small>WASD　Ходьба　　 E　Действие　　 Esc　Курсор</small><div id="floor"></div></footer>
</div>`
const el = (s: string) => document.querySelector<HTMLElement>(s)!
const action = el('#message span'),
  ride = el('#ride'),
  stick = el('#stick')
const labels = {
  open: 'Открыть',
  close: 'Закрыть',
  on: 'Включить',
  off: 'Выключить',
  sit: 'Сесть',
  stand: 'Встать',
  take: 'Взять',
  place: 'Поставить',
  inspect: 'Осмотреть',
  carry: 'Нести',
}
const app = mount(el('#gallery'), plan, {
  hour: 16.5,
  storageKey: false,
  onTarget(target) {
    action.textContent = target && target.id !== 'lift' ? 'E　' + labels[target.action] : ''
  },
})
const { world, scene } = app
const lift = world.structure.lifts[0]
const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('nav button'))
const shots = [
  [6.8, 8.82, 0, -14, 2],
  [5.36, 5.11, 0, -33, 4],
  [7.39, 2.82, 2.7, -139, -25],
  [11, 4.05, 0, -78, 9],
]
let index = -1
function choose(n: number) {
  if (lift.duration) return
  const [x, z, height, yaw, pitch] = shots[n]
  const prev = world.player.y
  world.player.y = n === 3 ? lift.platform.top : height
  if (!app.poseAt(x, z, yaw, pitch)) {
    world.player.y = prev
    return
  }
  index = n
  buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(n === k)))
  app.renderer.domElement.focus()
}
buttons.forEach((b, k) => (b.onclick = () => choose(k)))
choose(0)
let day = true
el('#time').onclick = () => {
  day = !day
  app.configure({ hour: day ? 16.5 : 21.75 })
  el('#time').textContent = day ? 'День ◐' : 'Вечер ◑'
  app.renderer.domElement.focus()
}
// Turned pendants and brass lamp cords give the double-height room a visual scale.
const shade = new T.MeshStandardMaterial({
  color: '#fff1d2',
  emissive: '#ffe4b2',
  emissiveIntensity: 1.55,
  roughness: 0.72,
})
const cord = new T.MeshStandardMaterial({ color: '#523d2c', metalness: 0.63, roughness: 0.31 })
for (const [x, z, h, r] of [
  [3.3, 5.38, 3.8, 0.325],
  [4.12, 5.11, 3.34, 0.265],
  [3.92, 5.96, 2.92, 0.21],
]) {
  const bead = new T.Mesh(new T.SphereGeometry(r, 36, 22), shade)
  bead.position.set(x, h, z)
  const pole = new T.Mesh(new T.CylinderGeometry(0.009, 0.009, plan.height - h, 8), cord)
  pole.position.set(x, (h + plan.height) / 2, z)
  const cap = new T.Mesh(new T.CylinderGeometry(0.064, 0.091, 0.087, 24), cord)
  cap.position.set(x, h + r, z)
  scene.add(bead, pole, cap)
}
function runLift() {
  world.ride(lift.id)
  app.renderer.domElement.focus()
}
ride.onclick = runLift
const events = new AbortController()
const { signal } = events
window.addEventListener(
  'keydown',
  (e) => {
    if (e.code === 'KeyL' && !e.repeat && !e.metaKey && !e.ctrlKey) runLift()
  },
  { signal },
)
let pointer: number | undefined
function steer(e: PointerEvent) {
  if (e.pointerId !== pointer) return
  const b = stick.getBoundingClientRect()
  const x = e.clientX - b.left - b.width / 2,
    z = e.clientY - b.top - b.height / 2
  const factor = 1 / Math.max(32, Math.hypot(x, z))
  app.move(-z * factor * 1.72, x * factor * 1.72)
  el('#stick b').style.transform = 'translate(' + x * factor * 26 + 'px,' + z * factor * 26 + 'px)'
}
stick.onpointerdown = (e) => {
  if (pointer !== undefined) return
  pointer = e.pointerId
  stick.setPointerCapture(pointer)
  steer(e)
}
stick.onpointermove = steer
function stop() {
  pointer = undefined
  app.move(0, 0)
  el('#stick b').style.transform = ''
}
stick.onlostpointercapture = stop
window.addEventListener('blur', stop, { signal })
const floor = el('#floor')
const refresh = window.setInterval(() => {
  const { x, z } = world.position,
    { y } = world.player
  const level = y > 2.65 ? '02　Галерея' : y > 0.21 ? 'Переход' : '01　Гостиная'
  const msg = level + '　/　+' + y.toFixed(2).replace('.', ',') + ' м'
  if (floor.textContent !== msg) floor.textContent = msg
  const dx = Math.abs(x - 11),
    dz = Math.abs(z - 4.05)
  const on = dx <= 0.58 && dz <= 0.58
  const near = Math.hypot(Math.max(dx - 0.8, 0), Math.max(dz - 0.8, 0))
  const can = on || (near > 0.216 && near <= 1.35 && Math.abs(lift.platform.top - y) > 1)
  ride.hidden = !can && !lift.duration
  const hint = lift.duration
    ? 'Лифт в пути'
    : 'L　' + (!on ? 'Вызвать лифт' : lift.platform.top ? 'Спуститься' : 'Подняться')
  if (ride.textContent !== hint) ride.textContent = hint
  if (index >= 0 && Math.hypot(x - shots[index][0], z - shots[index][1]) > 0.35) {
    buttons[index].setAttribute('aria-pressed', 'false')
    index = -1
  }
}, 140)
window.addEventListener(
  'pagehide',
  (e) => {
    if (e.persisted) return
    clearInterval(refresh)
    events.abort()
    app.dispose()
  },
  { once: false },
)
