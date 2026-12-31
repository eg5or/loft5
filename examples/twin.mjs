import { mount } from '../src/runtime.ts'
import { DigitalTwin, sandboxExamples } from '../src/twin.ts'
import { interiorTwin } from '../src/interiorTwin.ts'
import { readUtilities } from '../src/utilities.ts'
import plan from './residence.json'
const $ = (id) => document.getElementById(id)
const labels = {
  living: 'Кухня-гостиная',
  loggia: 'Лоджия',
  bedroom: 'Спальня',
  dressing: 'Гардеробная',
  office: 'Кабинет',
  hall: 'Прихожая',
  bath: 'Ванная',
}
const names = {
  arco: 'Торшер в гостиной',
  bedside: 'Спальня',
  'reading-lamp': 'Кабинет',
  robot: 'Робот-пылесос',
  cinema: 'Телевизор',
  blind: 'Шторы',
  window: 'Проветривание',
  fan: 'Вытяжка',
  heater: 'Тёплый пол в ванной',
  washer: 'Стиральная машина',
  '@environment': 'За окном',
}
const poses = [
  [3.39, 4.47, -17],
  [-0.31, 3.37, -150],
  [10.29, 0.67, -146],
  [10.59, 4.37, -117],
  [3.19, 7.47, -65],
  [4.39, 5.87, 128],
  [7.89, 7.97, 60],
]
const fixtures = ['arco', 'bedside', 'reading-lamp']
const devices = plan.rooms.flatMap(({ id: room, at: [x, z], size: [w, h] }, i) => [
  {
    id: 'air-' + room,
    room,
    kind: 'climate',
    state: {
      temperature: [22.6, 18.3, 21.2, 21.4, 22.1, 21.5, 23.2][i],
      humidity: [43, 55, 47, 45, 46, 45, 53][i],
      co2: 516 + i * 26,
    },
  },
  {
    id: 'zone-' + room,
    room,
    kind: 'presence',
    state: { battery: 98 - i * 8 },
    zone: { at: [x + w / 2, z + h / 2], radius: Math.min(w, h) * 0.47 },
  },
])
const add = (id, kind, state = {}, room = 'living') => devices.push({ id, room, kind, state })
fixtures.forEach((id, i) =>
  add(
    id,
    'light',
    { on: i !== 2, brightness: i ? 80 : 92, color: '#fff6e8' },
    ['living', 'bedroom', 'office'][i],
  ),
)
add('blind', 'curtain')
add('window', 'window')
add('robot', 'robot')
add('fan', 'fan')
add('cinema', 'tv')
add('outside', 'weather')
add('lux', 'lux')
add('heater', 'heater', {}, 'bath')
add('washer', 'washer', {}, 'bath')
const route = [
  [3.44, 4.44],
  [3.57, 3.32],
  [3.51, 1.56],
  [1.32, 1.56],
  [3.48, 1.56],
  [3.6, 3.99],
  [5.18, 4.1],
  [6.58, 4.33],
  [6.58, 3.25],
]
const t = new DigitalTwin(devices, { hour: 16.5, route })
const read = (id) => t.read(id) ?? {}
const set = (id, patch) => {
  t.set(id, patch)
  refresh()
}
let app = mount($('view'), plan, {
  storageKey: false,
  hour: t.hour,
  plugins: [interiorTwin(t, { lights: fixtures, curtains: { park: 'blind' }, tv: 'cinema', robot: 'robot' })],
  onUse: ({ id }) => {
    if (fixtures.includes(id) || id === 'cinema') set(id, { on: !read(id).on })
  },
  onTarget: (target) => {
    $('reticle').style.width = $('reticle').style.height = target ? '10px' : '6px'
  },
  onMessage: note,
})
let tab = 'controls',
  playing = false,
  remote = false,
  generation = 0,
  seq = 0,
  testLight = false,
  heartbeat = 0,
  previous = '',
  timer
function note(s) {
  $('warning').textContent = s
  $('warning').hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => ($('warning').hidden = true), 3200)
}
function button(text, run, container) {
  const b = document.createElement('button')
  b.textContent = text
  b.onclick = run
  $(container).append(b)
  return b
}
function go(k) {
  tab = k
  for (const b of document.querySelectorAll('nav button')) {
    const open = b.dataset.tab === k
    b.setAttribute('aria-current', String(open))
    $(b.dataset.tab).hidden = !open
  }
  document.querySelector('aside').scrollTop = 0
  refresh()
}
for (const b of document.querySelectorAll('nav button')) b.onclick = () => go(b.dataset.tab)
$('map').onclick = () => go(tab === 'layers' ? 'controls' : 'layers')
const toggles = [...fixtures, 'robot', 'cinema', 'window', 'fan', 'heater', 'washer']
for (const id of toggles) {
  const b = button(
    names[id],
    () => set(id, { on: !read(id).on }),
    fixtures.includes(id) ? 'lamps' : 'devices',
  )
  b.id = 'toggle-' + id
  b.className = 'switch'
}
$('all').onclick = () => {
  const on = !fixtures.some((id) => read(id).on)
  for (const id of fixtures) t.set(id, { on })
  refresh()
}
for (const [el, key] of [
  ['brightness', 'brightness'],
  ['tint', 'color'],
  ['kelvin', 'kelvin'],
])
  $(el).oninput = (e) => set('arco', { [key]: key === 'color' ? e.target.value : +e.target.value, on: true })
$('blinds').oninput = (e) => set('blind', { target: +e.target.value })
$('hour').oninput = $('weather').onchange = () => {
  t.environment(+$('hour').value, $('weather').value)
  refresh()
}
$('scenes').onclick = (e) => {
  const mode = e.target.dataset.scene
  if (!mode) return
  t.environment({ day: 9, evening: 19, night: 1 }[mode], t.weather)
  for (const id of fixtures) t.set(id, { on: mode === 'evening', brightness: 74 })
  set('blind', { target: mode === 'day' ? 100 : mode === 'night' ? 0 : 40 })
}
const pad = (n) => String(Math.floor(n)).padStart(2, '0')
const stamp = (s) => (s >= 3600 ? pad(s / 3600) + ':' : '') + pad((s / 60) % 60) + ':' + pad(s % 60)
$('run').onclick = () => {
  $('results').replaceChildren()
  for (const row of sandboxExamples()) {
    const p = document.createElement('p')
    p.textContent =
      (row.ok ? '✓ ' : '✗ ') + row.name + ' · ' + row.actual + (row.ok ? '' : ' / ожидалось ' + row.expected)
    $('results').append(p)
  }
}
function snapshot() {
  t.ingest('arco', { on: testLight, brightness: 92, kelvin: 2700, available: true }, ++seq, generation)
}
$('source').onclick = () => {
  playing = false
  t.resume()
  if (remote) {
    t.disconnect()
    t.simulate()
  } else {
    generation = t.connect(['arco'])
    testLight = false
    snapshot()
  }
  remote = !remote
  $('mock').hidden = !remote
  $('source').textContent = remote ? 'Вернуться к симуляции' : 'Проверить Live'
  refresh()
}
$('allow').onclick = () => {
  if (t.mode === 'control') t.disableControl()
  else
    t.enableControl(['arco'], ({ on }) => {
      testLight = on
      snapshot()
    })
  refresh()
}
$('remote').onclick = () => {
  testLight = !testLight
  snapshot()
  refresh()
}
$('testCmd').onclick = () => {
  const id = t.request('arco', !read('arco').on)
  if (!id) return note('Нет свежих данных')
  const dialog = $('ask')
  dialog.returnValue = 'cancel'
  dialog.onclose = async () => {
    if (dialog.returnValue === 'send')
      note((await t.confirm(id)) ? 'Макет обновлён' : 'Подтверждение устарело')
    refresh()
  }
  dialog.showModal()
}
$('resume').onclick = () => {
  playing = false
  t.resume()
  refresh()
}
$('play').onclick = () => {
  playing = !playing
  if (playing && (t.mode !== 'replay' || t.seconds >= t.now)) t.seek(t.firstTime)
  refresh()
}
$('time').oninput = (e) => {
  playing = false
  t.seek(+e.target.value)
  refresh()
}
const num = (v) => (v == null ? '—' : Math.round(v))
function watts(room) {
  const states = devices
    .filter((d) => !room || d.room === room)
    .map((d) => read(d.id))
    .filter((s) => s.available && s.watts != null)
  return states.length ? states.reduce((a, s) => a + s.watts, 0) : undefined
}
function roomValue(id, field) {
  if (field === 'watts') return watts(id)
  const state = read((['presence', 'battery'].includes(field) ? 'zone-' : 'air-') + id)
  if (!state.available) return
  return field === 'presence' ? +state.on : state[field]
}
const units = { temperature: '°', humidity: '%', watts: ' Вт', co2: ' ppm', battery: '%', presence: '' }
const fieldText = (v, k) => (v == null ? '—' : k === 'presence' ? (v ? 'Есть' : 'Нет') : num(v) + units[k])
const zones = plan.rooms.map(({ id }, i) =>
  button(
    labels[id],
    () => {
      const [x, z, yaw] = poses[i]
      if (!app.poseAt(x, z, yaw, -9)) note('Точка занята')
      refresh()
    },
    'rooms',
  ),
)
const routeStyles = {
  electric: { name: 'Электрика', color: '#ab4b17', dash: 'none' },
  water: { name: 'Вода', color: '#1e649d', dash: '.34 .2' },
  ventilation: { name: 'Вентиляция', color: '#22684e', dash: '.04 .24' },
}
// Illustrations have no measurement metadata and cannot pass local import.
const examples = [
  {
    kind: 'electric',
    label: 'Щиток → кабинет',
    height: 2.7,
    points: [
      [6.5, 7.9],
      [6.5, 5.7],
      [3.4, 5.7],
      [3.4, 7.9],
    ],
  },
  {
    kind: 'water',
    label: 'Стояк → мойка',
    depth: 0.1,
    points: [
      [8.9, 6.3],
      [7, 6.3],
      [7, 0.4],
      [5.2, 0.4],
    ],
  },
  {
    kind: 'ventilation',
    label: 'Вытяжка → шахта',
    height: 2.9,
    points: [
      [6.8, 0.8],
      [7.4, 0.8],
      [7.4, 5.9],
      [10.5, 5.9],
      [10.5, 6.6],
    ],
  },
]
const metres = (n) => String(n).replace('.', ',') + ' м'
let routes = []
let importGeneration = 0
let routesChanged = true
function showRoutes(next) {
  importGeneration++
  routesChanged = true
  routes = next
  const demo = routes === examples
  $('clearRoutes').hidden = !routes.length
  $('routeNotice').textContent = demo
    ? 'Учебная схема. Все трассы и размеры вымышлены.'
    : routes.length
      ? 'Локальный обмер. Источник и погрешность указал автор файла.'
      : 'Трассы скрыты. Откройте локальный файл обмера для Residence 01 или выберите учебную схему.'
  $('routes').replaceChildren()
  for (const r of routes) {
    const { name, color } = routeStyles[r.kind]
    const b = button(
      '',
      () => {
        routesChanged = true
        b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))
        refresh()
      },
      'routes',
    )
    b.className = 'switch'
    b.setAttribute('aria-pressed', 'true')
    const content = document.createElement('span')
    const title = document.createElement('span')
    title.className = 'route-type ' + r.kind
    title.style.setProperty('--tone', color)
    title.textContent = name
    const detail = document.createElement('span')
    detail.className = 'route-note'
    detail.textContent =
      (r.depth != null ? 'Глубина ' + metres(r.depth) : 'Высота ' + metres(r.height)) +
      (demo ? ' · условно' : ' · ±' + metres(r.precision) + ' · ' + r.source)
    content.append(title, ' · ' + r.label, detail)
    b.append(content)
  }
  refresh()
}
$('exampleRoutes').onclick = () => showRoutes(examples)
$('clearRoutes').onclick = () => showRoutes([])
$('openRoutes').onclick = () => $('routeFile').click()
$('routeFile').onchange = async (e) => {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file) return
  showRoutes([])
  if (file.size > 512 * 1024) return note('Размер файла превышает 512 КиБ.')
  const current = importGeneration
  try {
    const source = await file.text()
    // A newer selection or a clear action always wins a slow local file read.
    if (current !== importGeneration) return
    showRoutes(readUtilities(plan, JSON.parse(source)).routes)
  } catch {
    if (current !== importGeneration) return
    note('Проверьте план, метры, координаты и данные обмера каждой трассы.')
  }
}
function drawRoutes() {
  let svg = ''
  routes.forEach(({ kind, points }, i) => {
    if ($('routes').children[i].getAttribute('aria-pressed') !== 'true') return
    const { color, dash } = routeStyles[kind]
    // Only validated numeric points and fixed styles enter SVG. Labels stay in text nodes.
    const path = points.join(' ')
    const [x, z] = points[0],
      [u, v] = points.at(-1)
    svg += `<g stroke="${color}" stroke-width=".12" stroke-linecap="round" stroke-linejoin="round" fill="none">
      <polyline stroke="#fff" stroke-width=".22" points="${path}"/>
      <polyline stroke-dasharray="${dash}" points="${path}"/>
      <circle cx="${x}" cy="${z}" r=".15" stroke-width=".08" fill="#fff"/>
      <circle cx="${u}" cy="${v}" r=".15" stroke="#fff" stroke-width=".06" fill="${color}"/>
    </g>`
  })
  return svg
}
const drawn = new Map()
function renderMap(id, svg) {
  if (drawn.get(id) === svg) return
  $(id).innerHTML = svg
  drawn.set(id, svg)
}
const zoneRadius = new Map(devices.filter((d) => d.zone).map((d) => [d.room, d.zone.radius]))
function map(p, large) {
  const field = $('layer').value
  const utilities = large && field === 'utilities'
  if (utilities && !routesChanged) return
  if (large) routesChanged = !utilities
  let s = '<svg viewBox="-1.7 -.15 13.1 8.67">'
  plan.rooms.forEach(({ id, at: [x, z], size: [w, h] }, i) => {
    const radius = zoneRadius.get(id)
    const coverage = field === 'coverage'
    const v =
      !large || utilities
        ? undefined
        : coverage
          ? (100 * Math.PI * radius ** 2) / (w * h)
          : roomValue(id, field)
    const hue =
      field === 'temperature'
        ? Math.max(14, 195 - (v - 18) * 33)
        : field === 'battery'
          ? v * 1.5
          : field === 'humidity'
            ? 190
            : field === 'presence'
              ? 158
              : 32
    const intensity =
      field === 'watts' ? v / 250 : field === 'co2' ? v / 1000 : field === 'presence' ? v : 0.55
    const bg =
      utilities || (large && coverage)
        ? '#fcfbf6'
        : large
          ? v == null
            ? '#d8d6cf'
            : 'hsl(' + hue + ',39%,' + (86 - Math.min(intensity, 1) * 32) + '%)'
          : id === p.id
            ? '#ffd49e'
            : '#fffc'
    s +=
      '<rect x="' +
      (x + 0.035) +
      '" y="' +
      (z + 0.035) +
      '" width="' +
      (w - 0.07) +
      '" height="' +
      (h - 0.07) +
      '" fill="' +
      bg +
      '"/>'
    if (utilities) return
    if (large) {
      const value = coverage ? num(v) + '%' : fieldText(v, field)
      const text = labels[id] + '　' + value + (coverage ? ' · R ≈ ' + metres(+radius.toFixed(2)) : '')
      if (zones[i].textContent !== text) zones[i].textContent = text
      if (field === 'presence' || coverage)
        s +=
          '<circle cx="' +
          (x + w / 2) +
          '" cy="' +
          (z + h / 2) +
          '" r="' +
          radius +
          '" fill="#38665033" stroke="#286350" stroke-width=".03" stroke-dasharray=".1 .12"/>'
      s +=
        '<text x="' +
        (x + w / 2) +
        '" y="' +
        (z + h / 2 + 0.16) +
        '" font-size="' +
        (w < 2 ? 0.31 : 0.44) +
        '" text-anchor="middle" fill="#14291d">' +
        value +
        '</text>'
    }
  })
  if (utilities) {
    renderMap('floor', s + drawRoutes() + '</svg>')
    return
  }
  const at = read('robot').at
  if (at) s += '<circle cx="' + at[0] + '" cy="' + at[1] + '" r=".18" fill="#47757a"/>'
  s +=
    '<circle cx="' +
    app.world.position.x +
    '" cy="' +
    app.world.position.z +
    '" r=".23" fill="#ca4c29" stroke="#fff" stroke-width=".06"/></svg>'
  renderMap(large ? 'floor' : 'map', s)
}
$('layer').onchange = () => refresh()
function refresh() {
  const { x, z } = app.world.position
  const r =
    plan.rooms.find(({ at: [a, b], size: [w, h] }) => x >= a && x <= a + w && z >= b && z <= b + h) ??
    plan.rooms[0]
  const sim = t.mode === 'simulation'
  const env = Math.floor(t.hour * 60) + t.weather
  if (env !== previous) {
    app.configure({ hour: t.hour, weather: t.weather })
    previous = env
  }
  const air = read('air-' + r.id)
  $('where').textContent = labels[r.id]
  $('meter').textContent =
    pad(plan.rooms.indexOf(r) + 1) +
    ' / 07   ·   ' +
    (r.size[0] * r.size[1]).toFixed(1).replace('.', ',') +
    ' М²   ·   ' +
    stamp(t.hour * 60)
  $('clock').textContent = stamp(t.hour * 60)
  $('mode').textContent = {
    simulation: 'Симуляция',
    replay: 'Повтор',
    control: 'Макет · Управление',
    live: 'Макет · Чтение',
  }[t.mode]
  $('temp').textContent = air.temperature == null ? '—' : air.temperature.toFixed(1).replace('.', ',') + '°'
  $('humid').textContent = fieldText(air.humidity, 'humidity')
  $('power').textContent = fieldText(watts(), 'watts')
  map(r, false)
  if (tab === 'layers') {
    const layer = $('layer').value
    $('rooms').hidden = layer === 'utilities'
    $('routes').hidden = $('utilities').hidden = layer !== 'utilities'
    map(r, true)
    $('legend').textContent =
      layer === 'utilities'
        ? routes.length
          ? 'Пустой кружок — начало, закрашенный — конец. Переключатели показывают и скрывают трассы.'
          : ''
        : layer === 'coverage'
          ? 'Условный радиус датчика присутствия и доля площади комнаты внутри круга. Мебель и препятствия не учтены.'
          : remote
            ? 'Макет передаёт только состояние торшера. Прочерк означает отсутствие данных.'
            : 'Расчётные данные. Оранжевая точка — вы, синяя — робот. Нажмите на комнату, чтобы перейти в неё.'
  }
  for (const i of document.querySelectorAll(
    '#controls input,#controls select,#controls button,#scenes button',
  ))
    i.disabled = !sim
  $('allow').textContent = t.mode === 'control' ? 'Отключить управление' : 'Разрешить управление макетом'
  $('testCmd').hidden = t.mode !== 'control'
  $('allow').disabled = $('remote').disabled = t.mode === 'replay'
  if (tab === 'controls') {
    for (const id of toggles) {
      const s = read(id),
        b = $('toggle-' + id)
      b.setAttribute('aria-pressed', String(!!s.on && !!s.available))
      b.textContent =
        names[id] + (!s.available ? ' · нет данных' : s.remaining ? ' · ' + stamp(s.remaining) : '')
    }
    $('all').textContent = fixtures.some((id) => read(id).on) ? 'Погасить всё' : 'Включить всё'
    const lamp = read('arco')
    $('bright').textContent = fieldText(lamp.brightness, 'humidity')
    $('k').textContent = lamp.kelvin ? lamp.kelvin + ' K' : '—'
    $('opened').textContent = fieldText(read('blind').position, 'humidity')
    for (const [id, value] of Object.entries({
      brightness: lamp.brightness,
      kelvin: lamp.kelvin,
      tint: lamp.color,
      blinds: read('blind').target,
      hour: t.hour,
      weather: t.weather,
    }))
      if (value != null && $(id) !== document.activeElement) $(id).value = value
  }
  if (tab === 'journal') {
    $('time').min = t.firstTime
    $('time').max = Math.max(0.001, t.now)
    $('time').value = t.seconds
    $('elapsed').textContent = stamp(t.seconds) + ' / ' + stamp(t.now)
    $('play').textContent = playing ? 'Пауза' : 'Воспроизвести'
    const events = t.timeline(24),
      last = events.at(-1)
    if (last !== lastEvent) {
      lastEvent = last
      $('events').replaceChildren()
      for (const row of events.slice(-24).reverse()) {
        const state = row.patch,
          detail =
            state.on != null
              ? state.on
                ? 'вкл.'
                : 'выкл.'
              : state.target != null
                ? state.target + '%'
                : state.weather
                  ? { snow: 'снег', rain: 'дождь', clear: 'ясно' }[state.weather]
                  : 'изменение'
        button(
          stamp(row.time) +
            '　' +
            (names[row.id] ?? labels[row.id.replace('zone-', '')] ?? 'Датчик') +
            ' · ' +
            detail,
          () => {
            playing = false
            t.seek(row.time)
            refresh()
          },
          'events',
        )
      }
    }
  }
}
let lastEvent,
  clock = performance.now()
const interval = setInterval(() => {
  const now = performance.now(),
    dt = Math.min(0.5, (now - clock) / 1000)
  clock = now
  if (document.hidden) return
  if (remote && (heartbeat += dt) > 25) {
    heartbeat = 0
    if (!document.querySelector('dialog[open]')) snapshot()
  }
  t.observe([app.world.position.x, app.world.position.z])
  t.step(dt)
  if (playing) {
    const target = t.seconds + dt * Number($('rate').value)
    if (target >= t.now) {
      playing = false
      t.resume()
    } else t.seek(target)
  }
  refresh()
}, 125)
const padEl = $('pad')
let pointer
function move(e) {
  if (pointer !== e.pointerId) return
  const b = padEl.getBoundingClientRect(),
    dx = e.clientX - b.left - 41,
    dy = e.clientY - b.top - 41,
    n = Math.max(24, Math.hypot(dx, dy))
  app.move((-dy / n) * 1.5, (dx / n) * 1.5)
  padEl.firstElementChild.style.transform = 'translate(' + (dx / n) * 24 + 'px,' + (dy / n) * 24 + 'px)'
}
padEl.onpointerdown = (e) => {
  pointer = e.pointerId
  padEl.setPointerCapture(pointer)
  move(e)
}
padEl.onpointermove = move
padEl.onlostpointercapture = () => {
  pointer = null
  app.move(0, 0)
  padEl.firstElementChild.style.transform = 'none'
}
window.addEventListener('pagehide', (e) => {
  if (!e.persisted) {
    clearInterval(interval)
    t.disconnect()
    app.dispose()
  }
})
showRoutes([])
go('controls')
