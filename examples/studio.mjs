import { propSpecs, addProp, placeProp } from '../src/edit-props.ts'
import { asPlayer, readWalk, readAmbience, portablePlan } from '../src/portable.ts'
import atelier from './atelier.json'
import original from './residence.json'
import { catalog, materials, mount, printJob, furnish } from '../src/index.ts'
import { inside, footprint, overlap } from '../src/layout.ts'
import { projectHistory, editItem, passages, problem } from '../src/edit.ts'
import { sketch, rooms } from './studio-plan.mjs'
import { volume, illustrations } from './studio-volume.mjs'
import { bindingHint, bindingKind, studioBindings } from './studio-bindings.mjs'
const $ = (id) => document.getElementById(id)
const node = (tag, text = '') => {
  const n = document.createElement(tag)
  n.textContent = text
  return n
}
const icons = {
  measure: 'M3 16L16 3L21 8L8 21ZM7 12L10 15M10 9L12 11M13 6L16 9',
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
  ['fan', 'Вентилятор', 0.43, 0.88, 0.36],
]
const specs = [
  ...catalog,
  ...propSpecs.map((s) => ({ ...s, asset: 'prop.' + s.kind })),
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
const item = () => plan().objects.find((o) => o.id === active) ?? plan().props?.find((o) => o.id === active)
const room = () =>
  plan().rooms.find((r) => r.id === active || (item() && inside(item().at, r))) || plan().rooms[0]
const name = (o) => specs.find((s) => s.asset === (o?.kind ? 'prop.' + o.kind : o?.asset))?.name || o?.id
const title = (r) => (Object.hasOwn(rooms, r.id) ? rooms[r.id] : r.id)
function toast(s) {
  clearTimeout(tid)
  $('message').textContent = s
  $('message').hidden = false
  tid = setTimeout(() => ($('message').hidden = true), 3600)
}
let savedRaw = null
let lockedSession = false
function failedSave(text) {
  $('saved').textContent = text
  $('saved').className = 'off'
}
try {
  savedRaw = localStorage.getItem(key)
  if (savedRaw !== null) {
    const data = JSON.parse(savedRaw)
    history = projectHistory(data.plan, readAmbience(data))
    ;({ hour, weather } = history.start)
    if (typeof data.active === 'string') active = data.active
  }
} catch {
  // Retain an unreadable draft. Never replace the only copy with the sample.
  lockedSession = true
  if (savedRaw !== null) {
    const recovery = button('Скачать прежнюю сессию', () =>
      download(savedRaw, 'application/json', 'LOFT5-recovery.json'),
    )
    recovery.id = 'recover'
    $('right').insertBefore(recovery, $('properties'))
    toast('Прежнюю сессию можно скачать в свойствах. Автосохранение приостановлено')
  } else toast('Сохранение недоступно. Скачайте проект в JSON')
}
const privateBindings = studioBindings(history)
let bindingsOpen = false
function save() {
  if (lockedSession) return failedSave('Сохраните копию в JSON')
  try {
    const raw = JSON.stringify({ plan: plan(), hour, weather, active })
    if (raw === savedRaw) return
    if (localStorage.getItem(key) !== savedRaw) {
      lockedSession = true
      toast('Проект изменён в другой вкладке. Скачайте текущую копию в JSON')
      return failedSave('Вкладки расходятся · скачайте JSON')
    }
    localStorage.setItem(key, raw)
    savedRaw = raw
    $('saved').textContent = 'Сохранено локально'
    $('saved').className = ''
  } catch {
    failedSave('Скачайте копию')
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
  ;({ hour, weather } = history.start)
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
function commit(label, fn, start, { newProject = false } = {}) {
  try {
    history.commit(label, fn, start)
    privateBindings.edited(newProject)
    if (newProject) bindingsOpen = false
    changed()
    return true
  } catch (e) {
    toast(e.message)
    props()
    return false
  }
}
function patch(label, fields) {
  return commit(label + ' · ' + name(item()), (p) => {
    const i = p.props?.findIndex((o) => o.id === active) ?? -1
    if (i < 0) return editItem(p, active, fields)
    const changed = { ...p.props[i], ...fields }
    p.props[i] = fields.at || fields.size ? placeProp(p, changed, changed.at) : changed
  })
}
const placing = () => $('entry').getAttribute('aria-pressed') === 'true'
function placeMode(value) {
  $('entry').setAttribute('aria-pressed', String(value))
  if (value) toast('Нажмите на свободный пол и потяните в сторону взгляда')
  else $('message').hidden = true
  stage?.draw?.()
}
function moveEntry(start) {
  const success = commit('Точка входа', (draft) => {
    draft.spawn = { ...draft.spawn, ...start }
    if (problem(draft)) throw Error('Выберите свободное место подальше от стен, дверей и мебели')
    const warning = passages(draft)
    if (warning) throw Error(warning)
  })
  if (success) {
    placeMode(false)
    const target = plan().rooms.find((r) => inside(start.at, r))
    if (target) select(target.id)
  }
}
$('entry').onclick = () => placeMode(!placing())
const ui = {
  plan,
  patch,
  select,
  placing,
  moveEntry,
  selected: () => active,
  viewport,
  hour: () => hour,
  snap: () => binding,
}
const specGroup = (s) =>
  s.kind
    ? 'В руки'
    : s.asset.startsWith('plant.')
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
  if (spec.kind) {
    const preferred = item()?.kind ? undefined : active
    if (
      commit('Добавление · ' + spec.name, (draft) => {
        const added = addProp(draft, spec.kind, id, r, preferred)
        ;(draft.props ??= []).push(added)
      })
    ) {
      select(id)
      close()
      const height = item().y || 0
      toast(spec.name + (height ? ' · на высоте ' + +(100 * height).toFixed(1) + ' см' : ' · на полу'))
    }
    return
  }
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
function bindingPanel(el, o) {
  const kind = bindingKind(o)
  if (!kind && !privateBindings.size) return
  const panel = node('details'),
    summary = node('summary', 'Home Assistant'),
    count = node('span'),
    body = node('div'),
    status = node('p'),
    input = node('input'),
    apply = button('Привязать', submit),
    unlink = button('Отвязать', () => {
      privateBindings.remove(o.id)
      update('Привязка удалена')
    }),
    clear = button('Удалить все привязки', () => {
      if (!confirm('Удалить все привязки из памяти вкладки? Восстановить их через историю нельзя.')) return
      privateBindings.clear()
      if (kind) update('Все привязки удалены')
      else panel.remove()
    }),
    downloadAll = button('Скачать привязки', () => {
      download(JSON.stringify(privateBindings.snapshot(), null, 2), 'application/json', 'LOFT5-bindings.private.json')
    })
  panel.id = 'haBindings'
  panel.open = bindingsOpen
  panel.ontoggle = () => {
    if (panel.isConnected) bindingsOpen = panel.open
  }
  summary.append(count)
  body.append(node('b', 'Только чтение · без подключения'))
  status.id = 'haStatus'
  status.setAttribute('role', 'status')
  if (kind) {
    const label = node('label', 'ID сущности для «' + o.id + '»')
    input.id = 'haEntity'
    input.autocomplete = 'off'
    input.autocapitalize = 'none'
    input.spellcheck = false
    input.setAttribute('autocorrect', 'off')
    input.setAttribute('aria-describedby', status.id)
    input.placeholder = bindingHint(kind)
    input.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.isComposing && !apply.disabled) submit()
    }
    input.oninput = () => {
      const dirty = input.value !== (privateBindings.get(o.id) ?? '')
      input.removeAttribute('aria-invalid')
      apply.disabled = !dirty || !input.value
      downloadAll.disabled = dirty
      status.textContent = dirty ? 'Примените изменение до смены предмета.' : ''
    }
    label.append(input)
    body.append(label, row(apply, unlink), status)
  } else body.append(node('p', 'Для изменения выберите привязанный предмет на плане.'))
  body.append(
    node('p', 'Привязки хранятся в этой вкладке до перезагрузки или смены проекта. В план и HTML они не попадут.'),
    downloadAll,
    clear,
  )
  function update(message) {
    const value = privateBindings.get(o?.id)
    count.textContent = privateBindings.size || ''
    input.value = value ?? ''
    input.removeAttribute('aria-invalid')
    apply.textContent = value ? 'Обновить' : 'Привязать'
    apply.disabled = true
    unlink.hidden = !value
    downloadAll.hidden = !privateBindings.size
    downloadAll.disabled = false
    clear.hidden = privateBindings.size <= (value ? 1 : 0)
    status.textContent = message
  }
  function submit() {
    try {
      privateBindings.assign(o.id, input.value)
      update('Привязка сохранена в памяти вкладки')
    } catch (e) {
      status.textContent = e.message
      input.setAttribute('aria-invalid', 'true')
      input.focus()
    }
  }
  update('')
  panel.append(summary, body)
  el.append(panel)
}
const sets = [
  ['living', 'Гостиная'],
  ['bedroom', 'Спальня'],
  ['office', 'Кабинет'],
  ['kitchen', 'Кухня'],
  ['bath', 'Ванная'],
]
let preset = 'living'
function props() {
  const el = $('properties'),
    p = plan(),
    r = room(),
    o = item()
  $('projectName').textContent =
    p.id === 'residence-01' ? 'Residence 01' : p.id === 'atelier-01' ? 'Atelier 01' : p.id || 'Мой проект'
  $('meta').textContent =
    p.rooms.reduce((a, b) => a + b.size[0] * b.size[1], 0).toFixed(1) +
    ' м²  ·  ' +
    p.rooms.length +
    ' зон  ·  ' +
    (p.objects.length + (p.props?.length || 0)) +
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
  if (!o || !p.objects.length) {
    const arrange = button('Расставить мебель', () => {
      let result
      const ok = commit('Расстановка · ' + sets.find(([key]) => key === preset)[1], (draft) => {
        result = furnish(draft, r.id, preset)
        Object.assign(draft, result.plan)
      })
      if (ok) {
        select(result.objects[0])
        close()
        const count = result.objects.length + result.props.length
        toast(
          'Добавлено предметов · ' +
            count +
            (result.skipped.length ? ' · Не хватило места для ' + result.skipped.length : '') +
            ' · Можно отменить',
        )
      }
    })
    arrange.id = 'furnish'
    el.append(
      field('Назначение комнаты', 'select', preset, (v) => (preset = v), sets),
      arrange,
    )
  }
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
        o.kind
          ? field('Опора, см', 'number', +((o.y || 0) * 100).toFixed(1), () => {}, {
              readOnly: true,
              title: 'Определяется по поверхности под предметом',
            })
          : field(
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
    if (o.kind) {
      const note = node('p', 'Перетащите на стол, тумбу или пол. В прогулке предмет можно взять в руки.')
      note.className = 'prop-note'
      el.append(note)
      const update = (label, extra) => patch(label, { components: { ...o.components, ...extra } })
      if (o.kind === 'mug' || o.kind === 'bottle') {
        const mug = o.kind === 'mug',
          value = o.components?.LiquidContainer,
          cfg = value && typeof value === 'object' ? value : {},
          max = cfg.capacityML ?? (mug ? 350 : 750),
          ml = Math.min(max, cfg.volumeML ?? (mug ? 240 : 595)),
          fill = (part) => update('Содержимое', { LiquidContainer: { ...cfg, ...part } })
        el.append(
          field('Напиток', 'select', cfg.liquid ?? (mug ? 'coffee' : 'water'), (v) => fill({ liquid: v }), [
            ['water', 'Вода'],
            ['tea', 'Чай'],
            ['coffee', 'Кофе'],
            ['juice', 'Сок'],
          ]),
          row(
            field(
              'Объём, мл',
              'number',
              max,
              (capacityML) => fill({ capacityML, volumeML: Math.min(capacityML, ml) }),
              { min: 1, max: 10000, required: true },
            ),
            field('Налито, мл', 'number', ml, (volumeML) => fill({ volumeML }), {
              min: 0,
              max,
              required: true,
            }),
          ),
          field('Может разбиться', 'checkbox', o.components?.Breakable ?? p.style === 'residence', (v) =>
            update('Прочность', { Breakable: v }),
          ),
        )
        if (!mug)
          el.append(field('Крышка закрыта', 'checkbox', cfg.sealed !== false, (sealed) => fill({ sealed })))
      }
      if (o.kind === 'book') {
        const data = o.components?.Readable
        el.append(
          field(
            'Текст книги · только в JSON',
            'text',
            typeof data === 'string' ? data : (data?.text ?? ''),
            (v) => update('Текст книги', { Readable: v || true }),
            { maxLength: 600, placeholder: 'До 600 знаков' },
          ),
        )
      }
    } else if (o.asset?.startsWith('plant.'))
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
    if (o.asset && !o.asset.startsWith('appliance.')) {
      el.append(
        field(
          'Износ · ' + Math.round(100 * (o.wear || 0)) + '%',
          'range',
          Math.round(100 * (o.wear || 0)),
          (v) => patch('Износ', { wear: v / 100 }),
        ),
      )
      if (o.type === 'sofa' && o.asset !== 'bed.platform')
        el.append(
          field('Подушки', 'number', o.pillows || 0, (v) => patch('Подушки', { pillows: v }), {
            min: 0,
            max: Math.min(12, Math.floor(o.size[0] / 0.52)),
            required: true,
          }),
        )
      if (o.type === 'sofa' || o.asset === 'bed.platform')
        el.append(field('Плед', 'checkbox', !!o.blanket, (v) => patch('Плед', { blanket: v })))
    }
    if (o.type === 'lamp')
      el.append(field('Свет в симуляции', 'checkbox', o.on !== false, (v) => patch('Свет', { on: v })))
    el.append(
      button('Удалить предмет', () =>
        commit('Удаление · ' + name(o), (p) => {
          if (o.kind) p.props = p.props.filter((x) => x.id !== o.id)
          else p.objects = p.objects.filter((x) => x.id !== o.id)
        }),
      ),
    )
  }
  bindingPanel(el, o)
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
      'Время · ' +
        String(Math.floor(hour)).padStart(2, '0') +
        ':' +
        String(Math.floor((hour % 1) * 60)).padStart(2, '0'),
      'range',
      hour,
      (v) => commit('Время суток', () => {}, { hour: v, weather }),
      { max: 23.75, step: 0.25 },
    ),
    field('Погода в прогулке', 'select', weather, (v) => commit('Погода', () => {}, { hour, weather: v }), [
      ['clear', 'Ясно'],
      ['rain', 'Дождь'],
      ['snow', 'Снег'],
    ]),
    field('Сетка · 5 см', 'checkbox', binding, (v) => (binding = v)),
    sec('Шаблоны проектов'),
    row(
      button('Residence 01', () => replace(original)),
      button('Atelier 01', () => replace(atelier)),
    ),
  )
}
function go(i) {
  privateBindings.go(i)
  changed()
}
$('undo').onclick = () => go(history.index - 1)
$('redo').onclick = () => go(history.index + 1)
function replace(data, start) {
  const ok = commit(
    'Загрузка проекта',
    (p) => {
      for (const k of Object.keys(p)) delete p[k]
      for (const [k, v] of Object.entries(structuredClone(data)))
        if (!['__proto__', 'constructor', 'prototype'].includes(k)) p[k] = v
    },
    start,
    { newProject: true },
  )
  if (ok) {
    viewport.pan = [0, 0]
    viewport.zoom = 1
    select(plan().objects[0]?.id || room().id)
    modeTo('plan')
    close()
  }
  return ok
}
async function trace(file = null) {
  close()
  try {
    const { openTrace } = await import('./studio-trace.mjs')
    await openTrace(file, replace)
  } catch (e) {
    toast(e.message)
  }
}
$('trace').onclick = () => trace()
$('open').onclick = () => $('file').click()
$('file').onchange = async (e) => {
  const file = e.target.files[0]
  if (!file) return
  try {
    if (/\.(png|jpe?g|svg|webp)$/i.test(file.name)) return await trace(file)
    if (file.size > 9000000) throw Error('Размер файла превышает 9 МБ')
    const data = readWalk(await file.text())
    replace(data.plan, data.start)
  } catch (e) {
    toast('Ошибка файла · ' + e.message)
  } finally {
    e.target.value = ''
  }
}
function download(text, type, filename) {
  const a = node('a'),
    url = URL.createObjectURL(new Blob([text], { type }))
  a.href = url
  a.download = filename.replace(/[?%*:"<>|/\\]/g, '-')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}
$('export').onclick = () =>
  download(JSON.stringify(plan(), null, 2), 'application/json', (plan().id || 'loft5') + '.json')

async function playerSource() {
  const encoded = $('playerTemplate')?.textContent
  if (!encoded) {
    // The development server provides this file after npm run build.
    const response = await fetch('/dist/player.html', { credentials: 'omit' })
    if (!response.ok) throw Error('Сначала выполните npm run build')
    return response.text()
  }
  const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  const decoded = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Response(decoded).text()
}
$('player').onclick = async () => {
  const b = $('player')
  b.disabled = true
  try {
    const snapshot = portablePlan(plan()),
      start = hour,
      sky = weather
    const html = asPlayer(await playerSource(), snapshot, start, sky)
    download(html, 'text/html;charset=utf-8', 'LOFT5-Walk.html')
  } catch (e) {
    toast(e.message)
  } finally {
    b.disabled = false
  }
}
document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return
  if (e.code === 'Escape' && placing()) placeMode(false)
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
  const bar = node('div')
  bar.id = 'walkActions'
  const touch = matchMedia('(pointer:coarse)').matches
  let game,
    sound = false,
    heldId = null
  function shortcuts() {
    const held = game.world.player.held
    heldId = held?.id || null
    const actions = held
      ? [
          ['inspect', 'R', 'Осмотр'],
          ['drop', 'Q', 'Уронить'],
          ['throw', 'P', 'Бросить'],
        ]
      : [
          ['crouch', '', 'Присесть'],
          ['jump', '', 'Прыжок'],
        ]
    if (held && game.world.devices.things.has(held.id)) {
      const verb = { mug: 'Выпить', bottle: 'Крышка', camera: 'Снять', book: 'Листать', box: 'Огонь' }[
        held.kind
      ]
      if (verb) actions.unshift(['activate', 'F', verb])
    }
    bar.replaceChildren()
    for (const [cmd, key, text] of actions) {
      if (!touch && !key) continue
      const b = button(touch ? text : key + ' · ' + text, () => {
        game.action(cmd)
        game.renderer.domElement.focus({ preventScroll: true })
      })
      b.dataset.action = cmd
      bar.append(b)
    }
    const audio = button(sound ? 'Звук вкл.' : 'Включить звук', () => {
      sound = !sound
      game.configure({ muted: !sound })
      shortcuts()
      game.renderer.domElement.focus({ preventScroll: true })
    })
    audio.setAttribute('aria-pressed', String(sound))
    bar.append(audio)
  }
  game = mount(host, plan(), {
    storageKey: false,
    plugins: plan()
      .objects.filter((o) => o.asset === 'appliance.printer')
      .map((o) =>
        printJob(o.id, 45, (progress) => {
          if (progress >= 1) toast('Деталь готова')
        }),
      ),
    hour,
    weather,
    onTarget: (t) => {
      $('use').textContent = t ? (touch ? '' : 'E · ') + verbs[t.action] : ''
      if (game && (game.world.player.held?.id || null) !== heldId) shortcuts()
    },
    onMessage: toast,
  })
  const pad = node('button', '✥')
  pad.id = 'joystick'
  pad.setAttribute('aria-label', 'Перемещение')
  host.append(pad, bar)
  shortcuts()
  $('use').onclick = () => {
    game.use()
    game.renderer.domElement.focus({ preventScroll: true })
  }
  game.renderer.domElement.focus({ preventScroll: true })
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
      pad.remove()
      bar.remove()
      $('use').onclick = null
      $('use').textContent = ''
    },
  }
}
function modeTo(next) {
  if (placing()) placeMode(false)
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
    ? matchMedia('(pointer:coarse)').matches
      ? 'Слева движение · справа обзор'
      : 'WASD · движение   /   E · действие   /   Esc · курсор'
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
