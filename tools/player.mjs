import { mount } from '../dist/index.js'
const label = document.querySelector('footer')
const ru = navigator.language.startsWith('ru')
const touch = matchMedia('(pointer:coarse)').matches
const words = {
  sit: 'Сесть',
  stand: 'Встать',
  carry: 'Нести',
  inspect: 'Осмотреть',
  take: 'Взять',
  place: 'Поставить',
  open: 'Открыть',
  close: 'Закрыть',
  on: 'Включить',
  off: 'Выключить',
}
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
    onMessage: text=>{label.textContent=text},
  })
  const bar = document.createElement('aside')
  bar.style.cssText =
    'position:fixed;right:12px;top:12px;display:flex;flex-flow:row wrap;gap:4px;justify-content:end;max-width:70vw'
  document.body.append(bar)
  for (const [cmd, en, title] of [
    ['crouch', 'Crouch', 'Присесть'],
    ['jump', 'Jump', 'Прыжок'],
    ['activate','F · Use','F · Действие'],
    ['inspect', 'R · Inspect', 'R · Осмотр'],
    ['drop', 'Q · Drop', 'Q · Уронить'],
    ['throw', 'P · Throw', 'P · Бросить'],
    ['reset', 'Reset', 'Сброс'],
  ]) {
    const b = document.createElement('button')
    b.style.cssText =
      'position:static;display:block;width:auto;height:32px;font-size:12px;padding:4px 8px;touch-action:manipulation'
    const caption = ru ? title : en
    b.textContent = touch ? caption.replace(/^[FRQP] · /, '') : caption
    b.onclick = () => {
      if (cmd === 'reset') {
        if (!confirm(ru ? 'Вернуть предметы на места?' : 'Reset saved positions?')) return
        app.action(cmd)
        location.reload()
        return
      }
      app.action(cmd)
    }
    bar.append(b)
  }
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
