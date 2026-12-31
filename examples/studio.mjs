import original from './residence.json'
import { catalog, materials, mount } from '../src/index.ts'
import { inside, footprint, overlap } from '../src/layout.ts'
import { projectHistory, editItem, passages, problem } from '../src/edit.ts'
import { sketch, rooms } from './studio-plan.mjs'
import { volume, illustrations } from './studio-volume.mjs'
const $ = (id) => document.getElementById(id)
const node = (tag, text = '') => {
  const n = document.createElement(tag)
  n.textContent = text
  return n
}
const icons = {
  folder: 'M2 19V5H9L11 7H22V19Z M3 11H21',
  down: 'M12 3V16M6 10L12 16L18 10M3 16V21H21V16',
  undo: 'M9 5L3 11L9 17M3 11H15Q21 11 21 18',
  redo: 'M15 5L21 11L15 17M21 11H9Q3 11 3 18',
  close: 'M5 5L19 19M5 19L19 5',
  plan: 'M3 3H21V21H3ZM3 12H10M15 12H21M12 3V8M12 12V21',
  cube: 'M12 2L22 7V17L12 22L2 17V7ZM2 7L12 12L22 7M12 12V22',
  play: 'M6 3L20 12L6 21Z',
  settings: 'M4 6H20M4 12H20M4 18H20M9 4V8M14 10V14M7 16V20',
  library: 'M3 3H10V10H3ZM14 3H21V10H14ZM3 14H10V21H3ZM14 14H21V21H14Z',
}
for (const b of document.querySelectorAll('[data-icon]')) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'),
    p = document.createElementNS(svg.namespaceURI, 'path')
  svg.setAttribute('viewBox', '0 0 24 24')
  p.setAttribute('d', icons[b.dataset.icon])
  svg.append(p)
  b.prepend(svg)
}
const extra = [
  ['fridge', 'Холодильник', 0.8, 1.91, 0.72],
  ['tv', 'Телевизор', 1.65, 1.36, 0.45],
  ['monitor', 'Монитор', 0.9, 1.1, 0.54],
  ['coffee', 'Кофемашина', 0.45, 1.2, 0.53],
  ['printer', '3D-принтер', 0.72, 1.25, 0.62],
  ['speaker', 'Колонка', 0.3, 0.68, 0.33],
]
const specs = [
  ...catalog,
  ...extra.map(([a, name, ...size]) => ({ name, size, type: 'box', asset: 'appliance.' + a })),
]
const key = 'loft5.studio.1'
let history = projectHistory(original),
  hour = 16,
  weather = 'clear',
  binding = true,
  active = 'linen',
  mode = 'plan',
  stage,
  tid,
  pid
const viewport = { zoom: 1, pan: [0, 0] }
const plan = () => history.plan
const item = () => plan().objects.find((o) => o.id === active)
const room = () =>
  plan().rooms.find((r) => r.id === active || (item() && inside(item().at, r))) || plan().rooms[0]
const name = (o) => specs.find((s) => s.asset === o?.asset)?.name || o?.id
const title = (r) => (Object.hasOwn(rooms, r.id) ? rooms[r.id] : r.id)
function toast(s) {
  clearTimeout(tid)
  $('message').textContent = s
  $('message').hidden = false
  tid = setTimeout(() => ($('message').hidden = true), 3600)
}
try {
  const data = JSON.parse(localStorage.getItem(key))
  if (data) {
    history = projectHistory(data.plan)
    if (Number.isFinite(data.hour)) hour = data.hour
    if (['rain', 'clear', 'snow'].includes(data.weather)) weather = data.weather
    active = data.active
  }
} catch {
  toast('Не удалось восстановить сессию. Открыта исходная квартира')
}
function save() {
  try {
    localStorage.setItem(key, JSON.stringify({ plan: plan(), hour, weather, active }))
    $('saved').textContent = 'Сохранено локально'
    $('saved').className = ''
  } catch {
    $('saved').textContent = 'Скачайте копию'
    $('saved').className = 'off'
  }
}
const close = () => document.querySelectorAll('aside').forEach((el) => el.classList.remove('open'))
for (const b of document.querySelectorAll('[data-close]')) b.onclick = close
$('library').onclick = () => {
  close()
  $('left').classList.add('open')
}
$('details').onclick = () => {
  close()
  $('right').classList.add('open')
}
function select(id) {
  active = id
  props()
  stage?.draw?.()
  save()
}
function changed() {
  if (!item() && !plan().rooms.some((r) => r.id === active)) active = room().id
  save()
  if (mode === 'view') stage.refresh()
  else stage?.draw?.()
  props()
  clearTimeout(pid)
  pid = setTimeout(() => {
    const msg = passages(plan())
    if (msg) toast(msg)
  }, 160)
}
function commit(label, fn) {
  try {
    history.commit(label, fn)
    changed()
    return true
  } catch (e) {
    toast(e.message)
    props()
    return false
  }
}
function patch(label, fields) {
  return commit(label + ' · ' + name(item()), (p) => editItem(p, active, fields))
}
const ui = { plan, patch, select, selected: () => active, viewport, hour: () => hour, snap: () => binding }
const specGroup = (s) =>
  s.asset.startsWith('plant.')
    ? 'Растения'
    : s.asset.startsWith('appliance.')
      ? 'Техника'
      : s.type === 'lamp'
        ? 'Свет'
        : s.asset.startsWith('kitchen.')
          ? 'Кухня'
          : s.asset.startsWith('bath.')
            ? 'Ванная'
            : 'Мебель'
const group = $('category')
for (const section of ['Все предметы', ...new Set(specs.map(specGroup))]) group.add(new Option(section))
let pictures = new Map()
function tiles() {
  const q = $('search').value.toLowerCase().trim()
  $('tiles').replaceChildren()
  for (const s of specs) {
    if (
      (group.selectedIndex && specGroup(s) !== group.value) ||
      !(s.name + ' ' + s.asset).toLowerCase().includes(q)
    )
      continue
    const b = node('button'),
      c = node('canvas')
    b.dataset.asset = s.asset
    c.width = 230
    c.height = 150
    b.title = 'Добавить · ' + s.size.map((x) => Math.round(x * 100)).join(' × ') + ' см'
    b.append(pictures.get(s.asset) || c, node('span', s.name))
    b.onclick = () => add(s)
    $('tiles').append(b)
  }
  if (!$('tiles').children.length) $('tiles').append(node('p', 'Ничего не найдено'))
}
$('search').oninput = group.onchange = tiles
function add(spec) {
  const r = room(),
    p = plan()
  let id,
    n = 1
  do {
    id = 'obj-' + n++
  } while (
    [...p.objects, ...p.doors, ...p.rooms, ...(p.props ?? []), ...(p.windows ?? [])].some((a) => a.id === id)
  )
  const { type, size, asset } = spec
  const o = { id, type, asset, size: [...size], at: [0, 0] }
  if (type === 'lamp') o.on = true
  const boxes = p.objects.map(footprint),
    ps = []
  const [x, z] = r.at,
    [w, d] = r.size
  for (let a = x + size[0] / 2 + 0.06; a < x + w - size[0] / 2 - 0.04; a += 0.16)
    for (let b = z + size[2] / 2 + 0.06; b < z + d - size[2] / 2 - 0.04; b += 0.16)
      ps.push([+a.toFixed(2), +b.toFixed(2)])
  ps.sort(
    (a, b) => Math.hypot(a[0] - x - w / 2, a[1] - z - d / 2) - Math.hypot(b[0] - x - w / 2, b[1] - z - d / 2),
  )
  for (const at of ps) {
    o.at = at
    const box = footprint(o)
    if (
      boxes.some((b) => overlap(box, b)) ||
      p.doors.some(
        (a) =>
          Math.hypot(...a.at.map((v, i) => v - at[i])) < a.width * 0.46 + Math.max(size[0], size[2]) * 0.46,
      )
    )
      continue
    if (problem({ ...p, objects: [...p.objects, o] })) continue
    if (commit('Добавление · ' + spec.name, (plan) => plan.objects.push(o))) {
      select(id)
      close()
    }
    return
  }
  toast('Нет свободного места · ' + title(r) + '. Выберите другую комнату.')
}
function row(...children) {
  const r = node('div')
  r.className = 'row'
  r.append(...children)
  return r
}
function field(name, type, value, fn, options = {}) {
  const label = node('label', name),
    el = node(type === 'select' ? 'select' : 'input')
  if (type === 'select') for (const [v, t] of options) el.add(new Option(t, v))
  else {
    el.type = type
    Object.assign(el, options)
  }
  if (type === 'checkbox') {
    el.checked = value
    label.className = 'check'
    label.prepend(el)
  } else {
    el.value = value
    label.append(el)
  }
  el.onchange = () => {
    if (!el.checkValidity()) {
      el.reportValidity()
      return
    }
    fn(type === 'checkbox' ? el.checked : ['number', 'range'].includes(type) ? el.valueAsNumber : el.value)
  }
  return label
}
function button(t, fn) {
  const b = node('button', t)
  b.onclick = fn
  return b
}
function props() {
  const el = $('properties'),
    p = plan(),
    r = room(),
    o = item()
  $('projectName').textContent = p.id === 'residence-01' ? 'Residence 01' : p.id || 'Мой проект'
  $('meta').textContent =
    p.rooms.reduce((a, b) => a + b.size[0] * b.size[1], 0).toFixed(1) +
    ' м²  ·  ' +
    p.rooms.length +
    ' зон  ·  ' +
    p.objects.length +
    ' объектов'
  $('stats').textContent = title(r) + (o ? '  /  ' + name(o) : '')
  $('undo').disabled = !history.index
  $('redo').disabled = history.index >= history.names.length - 1
  $('history').replaceChildren(
    ...history.names
      .map((n, i) => {
        const b = button(n, () => go(i))
        if (i === history.index) b.className = 'active'
        return b
      })
      .reverse(),
  )
  const sec = (t) => node('strong', t)
  el.replaceChildren(
    field(
      'Комната',
      'select',
      r.id,
      select,
      p.rooms.map((r) => [r.id, title(r)]),
    ),
  )
  if (o) {
    el.append(sec(name(o)))
    const dims = (k, labels) =>
      row(
        ...labels.map((n, i) =>
          field(
            n,
            'number',
            +(o[k][i] * 100).toFixed(1),
            (v) =>
              patch(k === 'size' ? 'Размер' : 'Сдвиг', { [k]: o[k].map((x, j) => (i === j ? v / 100 : x)) }),
            { required: true, step: 0.1, min: k === 'size' ? 1 : -10000, max: 10000 },
          ),
        ),
      )
    el.append(dims('at', ['X, см', 'Z, см']), dims('size', ['Ш, см', 'В, см', 'Г, см']))
    el.append(
      row(
        field(
          'Поворот',
          'select',
          o.yaw || 0,
          (v) => patch('Поворот', { yaw: +v }),
          [0, 90, 180, 270].map((x) => [x, x + '°']),
        ),
        field(
          'Оттенок',
          'color',
          o.color || materials.find((m) => m.key === o.material)?.color || '#b39272',
          (v) => patch('Цвет', { color: v }),
        ),
      ),
    )
    if (o.asset?.startsWith('plant.'))
      el.append(
        field(
          'Вид растения',
          'select',
          o.asset,
          (v) => {
            const s = specs.find((s) => s.asset === v)
            patch('Замена', { asset: v, size: [...s.size] })
          },
          specs.filter((s) => s.asset.startsWith('plant.')).map((s) => [s.asset, s.name]),
        ),
      )
    else
      el.append(
        field(
          'Материал',
          'select',
          o.material || '',
          (v) => patch('Материал', { material: v || undefined, color: undefined }),
          [['', 'Исходный'], ...materials.map((m) => [m.key, m.name])],
        ),
      )
    el.append(
      field('Износ · ' + Math.round((o.wear || 0) * 100) + '%', 'range', (o.wear || 0) * 100, (v) =>
        patch('Износ', { wear: v / 100 }),
      ),
    )
    if (o.type === 'lamp')
      el.append(field('Свет включён', 'checkbox', o.on !== false, (v) => patch('Свет', { on: v })))
    el.append(
      button('Удалить предмет', () =>
        commit('Удаление · ' + name(o), (p) => {
          p.objects = p.objects.filter((x) => x.id !== o.id)
        }),
      ),
    )
  }
  function roomPatch(k, v) {
    commit('Отделка · ' + title(r), (p) => (p.rooms.find((x) => x.id === r.id)[k] = v))
  }
  el.append(
    sec('Отделка и свет'),
    row(
      field('Стены', 'color', r.wall || '#e9dfd0', (v) => roomPatch('wall', v)),
      field('Пол', 'color', r.floor || '#a47c57', (v) => roomPatch('floor', v)),
    ),
    field('Покрытие пола', 'select', r.floorType || 'wood', (v) => roomPatch('floorType', v), [
      ['wood', 'Паркет'],
      ['concrete', 'Бетон'],
      ['tile', 'Плитка'],
    ]),
    field(
      'Наполнение · ' + Math.round((p.clutter ?? 0.5) * 100) + '%',
      'range',
      (p.clutter ?? 0.5) * 100,
      (v) => commit('Наполнение', (p) => (p.clutter = v / 100)),
    ),
    field(
      'Время · ' + String(hour).padStart(2, '0') + ':00',
      'range',
      hour,
      (v) => {
        hour = v
        changed()
      },
      { max: 23 },
    ),
    field(
      'Погода в прогулке',
      'select',
      weather,
      (v) => {
        weather = v
        save()
      },
      [
        ['clear', 'Ясно'],
        ['rain', 'Дождь'],
        ['snow', 'Снег'],
      ],
    ),
    field('Привязки · 5 см', 'checkbox', binding, (v) => (binding = v)),
    button('Исходная квартира', () => replace(original)),
  )
}
function go(i) {
  history.go(i)
  changed()
}
$('undo').onclick = () => go(history.index - 1)
$('redo').onclick = () => go(history.index + 1)
function replace(data) {
  const ok = commit('Загрузка проекта', (p) => {
    for (const k of Object.keys(p)) delete p[k]
    for (const [k, v] of Object.entries(structuredClone(data)))
      if (!['__proto__', 'constructor', 'prototype'].includes(k)) p[k] = v
  })
  if (ok) {
    viewport.pan = [0, 0]
    viewport.zoom = 1
    select(plan().objects[0]?.id || room().id)
    modeTo('plan')
    close()
  }
}
$('open').onclick = () => $('file').click()
$('file').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  try {
    if (file.size > 5000000) throw Error('Размер файла превышает 5 МБ')
    const data = JSON.parse(await file.text())
    projectHistory(data)
    replace(data)
  } catch (e) {
    toast('Ошибка файла · ' + e.message)
  } finally {
    e.target.value = ''
  }
}
$('export').onclick = () => {
  const link = node('a'),
    url = URL.createObjectURL(new Blob([JSON.stringify(plan(), null, 2)], { type: 'application/json' }))
  link.href = url
  link.download = (plan().id || 'loft5') + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1200)
}
document.addEventListener('keydown', (e) => {
  if (mode === 'walk' || /INPUT|SELECT/.test(e.target.tagName) || !(e.ctrlKey || e.metaKey)) return
  const k =
    e.code === 'KeyZ'
      ? e.shiftKey
        ? 'redo'
        : 'undo'
      : e.code === 'KeyS'
        ? 'export'
        : e.code === 'KeyY'
          ? 'redo'
          : null
  if (k) {
    e.preventDefault()
    $(k).click()
  }
})
const verbs = {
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
function walk() {
  const host = $('stage')
  const game = mount(host, plan(), {
    storageKey: false,
    hour,
    weather,
    onTarget: (t) => ($('use').textContent = t ? 'E · ' + verbs[t.action] : ''),
    onMessage: toast,
  })
  const pad = node('button', '✥')
  pad.id = 'joystick'
  pad.setAttribute('aria-label', 'Перемещение')
  host.append(pad)
  const motion = (e) => {
    const r = pad.getBoundingClientRect()
    game.move((r.top + r.height / 2 - e.clientY) / 42, (e.clientX - r.left - r.width / 2) / 42)
  }
  pad.onpointerdown = (e) => {
    pad.setPointerCapture(e.pointerId)
    motion(e)
  }
  pad.onpointermove = (e) => {
    if (pad.hasPointerCapture(e.pointerId)) motion(e)
  }
  pad.onlostpointercapture = () => game.move(0, 0)
  const stat = setInterval(() => {
    $('stats').textContent = Math.round(game.stats().fps) + ' FPS'
  }, 800)
  return {
    dispose() {
      clearInterval(stat)
      game.dispose()
      game.renderer.forceContextLoss()
      pad.remove()
      $('use').textContent = ''
    },
  }
}
function modeTo(next) {
  stage?.dispose()
  stage = null
  close()
  mode = next
  const playing = mode === 'walk'
  document.body.classList.toggle('playing', playing)
  $('plan').classList.toggle('active', mode === 'plan')
  $('view').classList.toggle('active', mode === 'view')
  $('walk').lastChild.textContent = playing ? 'Выйти' : 'Прогулка'
  $('zoom').hidden = mode !== 'plan'
  $('cross').hidden = !playing
  $('hint').textContent = playing
    ? 'WASD · движение   /   E · действие   /   Esc · курсор'
    : mode === 'view'
      ? 'Вращайте вид мышью · колесо меняет масштаб'
      : 'Выберите предмет и перетащите · Alt отключает сетку'
  try {
    stage = playing ? walk() : mode === 'view' ? volume($('stage'), ui) : sketch($('stage'), ui)
  } catch (e) {
    if (mode === 'plan') throw e
    console.warn(e)
    toast('Не удалось открыть 3D · ' + e.message)
    modeTo('plan')
  }
  props()
}
$('plan').onclick = () => modeTo('plan')
$('view').onclick = () => modeTo('view')
$('walk').onclick = () => modeTo(mode === 'walk' ? 'plan' : 'walk')
for (const [k, v] of [
  ['plus', 1.25],
  ['minus', 0.8],
  ['fit', 0],
])
  $(k).onclick = () => stage.zoom(v)
modeTo('plan')
tiles()
save()
requestAnimationFrame(() => {
  try {
    pictures = illustrations(specs)
    let attempts = 0
    function apply() {
      for (const b of $('tiles').children) {
        const c = pictures.get(b.dataset.asset)
        if (c && c !== b.firstChild) b.firstChild.replaceWith(c)
      }
      if (pictures.size < specs.length && ++attempts < 150) requestAnimationFrame(apply)
    }
    apply()
  } catch (e) {
    console.warn(e)
  }
})
