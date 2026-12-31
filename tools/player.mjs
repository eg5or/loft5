import { mount } from '../dist/index.js'
const label = document.querySelector('footer')
const ru = navigator.language.startsWith('ru')
const touch = matchMedia('(pointer:coarse)').matches
const words = { open: 'Открыть', close: 'Закрыть', on: 'Включить', off: 'Выключить' }
function status(target) {
  label.textContent = target
    ? (touch ? '' : 'E · ') + (ru ? words[target.action] : target.action) + ' · ' + target.id
    : touch
      ? ru
        ? 'Обзор пальцем · касание'
        : 'Swipe to look · tap to use'
      : ru
        ? 'Клик · WASD · E · Esc'
        : 'Click · WASD · E · Esc'
}
status(null)
try {
  const app = mount(document.querySelector('main'), JSON.parse(document.querySelector('#plan').textContent), {
    onTarget: status,
  })
  const pad = document.querySelector('button')
  function steer(e) {
    if (!pad.hasPointerCapture(e.pointerId)) return
    const box = pad.getBoundingClientRect()
    const dx = e.clientX - box.left - box.width / 2
    const dy = box.height / 2 - e.clientY + box.top
    const scale = 2.2 / Math.max(46, Math.hypot(dx, dy))
    app.move(dy * scale, dx * scale)
  }
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId)
    steer(e)
  }
  pad.onpointermove = steer
  pad.onlostpointercapture = () => app.move(0, 0)
} catch (e) {
  label.textContent = ru ? 'Для запуска нужен WebGL 2' : 'WebGL 2 required'
  console.error(e)
}
