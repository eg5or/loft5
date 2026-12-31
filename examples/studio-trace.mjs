import { calibrate, assemble, traceRaster } from '../bin/capture-core.mjs'
import { pixels, sheet } from '../bin/capture-image.mjs'
import { validate } from '../src/validate.ts'

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2)
const clamp = (v, l, h) => Math.max(l, Math.min(v, h))
const f = (n) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })
const blank = () => ({ rectangles: [], gaps: [], line: null })
const tag = (i) => 'Комната ' + (i + 1)

function axes(rectangles, p, tolerance) {
  return p.map((c, i) => {
    const coords = rectangles.flatMap((r) => [r[i], r[i + 2]])
    return (
      coords.reduce(
        (best, n) =>
          Math.abs(n - c) <= tolerance && Math.abs(n - c) < Math.abs((best ?? Infinity) - c) ? n : best,
        null,
      ) ?? c
    )
  })
}
function edges(rectangles, p, along, tolerance) {
  const cross = 1 - along
  const hits = []
  for (const r of rectangles) {
    if (p[along] < r[along] || p[along] > r[along + 2]) continue
    for (const k of [cross, cross + 2]) {
      const delta = Math.abs(r[k] - p[cross])
      if (delta <= tolerance) hits.push({ edge: r[k], delta })
    }
  }
  return hits.sort((a, b) => a.delta - b.delta)
}
function typeOf([a, b, kind], rooms) {
  if (kind) return kind
  const along = a[0] === b[0] ? 1 : 0
  return edges(rooms, mid(a, b), along, 0.01).length === 2 ? 'door' : 'window'
}
function gapAt(rectangles, a, b, kind, tolerance, defaultLength) {
  const centre = mid(a, b)
  const click = distance(a, b) < tolerance * 0.25
  const axes = click ? [0, 1] : [Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? 0 : 1]
  const choices = []
  for (const axis of axes) {
    const matches = edges(rectangles, centre, axis, tolerance)
    if (matches.length) choices.push({ ...matches[0], axis })
  }
  if (!choices.length) return null
  const { axis, edge } = choices.sort((a, b) => a.delta - b.delta)[0]
  const length = click ? defaultLength : Math.abs(a[axis] - b[axis])
  if (!Number.isFinite(length) || length <= 0) return null
  const point = (sign) => centre.map((v, i) => (i === axis ? v + sign * length * 0.5 : edge))
  return [point(-1), point(1), kind]
}
function eraseAt({ gaps, rectangles }, p, tolerance) {
  const index = gaps.findLastIndex(([a, b]) => {
    const point = p.map((v, i) => clamp(v, Math.min(a[i], b[i]), Math.max(a[i], b[i])))
    return distance(p, point) < tolerance
  })
  if (index >= 0) {
    gaps.splice(index, 1)
    return true
  }
  const i = rectangles.findLastIndex(([l, t, r, b]) => p[0] >= l && p[0] <= r && p[1] >= t && p[1] <= b)
  if (i < 0) return false
  rectangles.splice(i, 1)
  return true
}

function auto(source) {
  const { rectangles, gaps } = traceRaster(pixels(source))
  if (rectangles.length > 128 || gaps.length > 256) throw Error('Разметьте основные стены вручную.')
  return { rectangles, gaps }
}

// A partial floor plan can be reviewed and corrected, but is never committed.
// The CLI and this editor share the same scale, wall alignment and opening solver.
export function draft(data, meters, height, id) {
  const { rectangles, gaps, line } = data
  if (!line) return { error: 'Отметьте два конца стены с известной длиной.' }
  if (!Number.isFinite(meters) || meters < 0.05 || meters > 1000)
    return { error: 'Введите длину отрезка в метрах.' }
  if (!Number.isFinite(height) || height < 2.1 || height > 100)
    return { error: 'Высота потолка должна быть от 2,1 до 100 м.' }
  if (!rectangles.length) return { error: 'Добавьте комнату, отметив два противоположных угла.' }
  if (rectangles.length > 128 || gaps.length > 256)
    return { error: 'Разбейте схему на части до 128 комнат и 256 проёмов.' }
  const measured = calibrate({ ...data, manual: true }, { scale: [distance(...line), meters] })
  if (measured.rectangles.some((r) => r[2] - r[0] < 0.6 || r[3] - r[1] < 0.6))
    return { error: 'Сторона комнаты короче 60 см. Проверьте масштаб и контуры.' }
  const { plan, evidence } = assemble(
    measured,
    { id, height, style: 'residence', names: rectangles.map((_, i) => tag(i)) },
    (p) => p,
  )
  const rejected = new Set()
  for (const { a, b } of evidence.discarded) {
    const i = measured.gaps.findIndex(([u, v]) => distance(a, u) < 0.01 && distance(b, v) < 0.01)
    if (i >= 0) rejected.add(i)
  }
  const issue = validate(plan)[0]
  let error = ''
  if (rejected.size)
    error = 'Проверьте красные проёмы. Дверь от 60 см на общей стене, окно от 20 см на наружной.'
  else if (plan.doors.length + plan.windows.length !== gaps.length)
    error = 'Два проёма совпадают. Сотрите один из них.'
  else if (issue) {
    if (issue.path.startsWith('rooms')) error = 'Проверьте размеры и пересечения комнат.'
    else if (issue.path.startsWith('windows'))
      error = 'Разведите окна и проверьте отступ от углов внешней стены.'
    else if (issue.path.startsWith('doors'))
      error = 'Разведите двери и проверьте, помещаются ли они на общей стене.'
    else error = 'Проверьте размеры комнат и масштаб.'
  } else if (evidence.disconnected.length)
    error =
      'Нет прохода к ' +
      evidence.disconnected.map((name) => '№ ' + name.split(' ').at(-1)).join(', ') +
      '. Добавьте дверь на общей стене.'
  const area = plan.rooms.reduce((n, r) => n + r.size[0] * r.size[1], 0)
  return { plan, error, rejected, area }
}

const tools = {
  scale: ['Масштаб', 'Отметьте два конца известного отрезка и укажите его длину в метрах.'],
  room: [
    'Комната',
    'Отметьте противоположные углы комнаты по центрам стен. Соседние стороны притянутся друг к другу.',
  ],
  door: [
    'Дверь',
    'Коснитесь общей стены, чтобы поставить дверь 90 см. Для своей ширины проведите вдоль проёма.',
  ],
  window: ['Окно', 'Коснитесь наружной стены для окна 1,4 м или проведите по его ширине.'],
  erase: ['Ластик', 'Коснитесь проёма или середины комнаты, чтобы удалить отметку.'],
  pan: ['Сдвиг', 'Перетащите увеличенную схему для обзора.'],
}
const colors = { scale: '#b74636', room: '#b36a1d', door: '#057461', window: '#1864bb', bad: '#ca2319' }

function example() {
  const c = document.createElement('canvas')
  c.width = 900
  c.height = 600
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, 900, 600)
  ctx.strokeStyle = '#363530'
  ctx.lineWidth = 9
  ctx.stroke(
    new Path2D('M50 250V50H180M340 50H850V550H50V400 M450 50V140M450 240V550 M450 300H610M710 300H850'),
  )
  return c
}

const view = `<style>
  :host{--accent:#f8bc6f;--secondary:#bfbeb7;--edge:#424341;font:14px/1.36 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f6f5ef;color-scheme:dark;display:block;height:100%}
  *{box-sizing:border-box} [hidden]{display:none!important}
  section{height:100%;display:flex;flex-direction:column;background:#202121}
  h2{margin:0;font-size:19px;font-weight:650;letter-spacing:-.03em}
  header,.row,nav,.bottom,.facts{display:flex;align-items:center;gap:8px}
  header{padding:14px 18px;border-bottom:1px solid var(--edge)}
  header small{margin-right:auto;margin-left:10px}
  small,.note,#facts{color:var(--secondary);font-size:13px}
  .label{font-weight:550;font-size:13px}
  button,input{appearance:none;min-width:0;font:inherit;color:inherit;background:#363736;border:1px solid transparent;border-radius:8px}
  button{font-size:13px;font-weight:550;min-height:36px;padding:7px 12px;cursor:pointer;white-space:nowrap;transition:background .12s}
  button:hover{background:#494b46}
  input:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  button:disabled{opacity:.42;cursor:default}
  .clear{background:transparent}
  .icon{min-width:36px;font-size:20px;line-height:1;padding:6px}
  #empty{flex:1;display:grid;place-items:center;min-height:0;overflow:auto;background:radial-gradient(#393a38 1px,transparent 1px) center/20px 20px}
  .card{display:grid;place-items:center;text-align:center;padding:32px 28px;border:1px solid var(--edge);max-width:90%;background:#242524;border-radius:16px;box-shadow:0 10px 24px #0001}
  .card svg{width:128px;height:80px;margin-bottom:16px}
  .card p{max-width:380px;color:var(--secondary);font-size:15px;margin:9px 0 20px}
  .card small{margin-top:16px}
  .primary,button[aria-pressed=true]{color:#2c2319;background:var(--accent)}
  .primary:hover,button[aria-pressed=true]:hover{background:#fdc783}
  #editor{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) clamp(245px,27%,308px)}
  .work{min-height:0;min-width:0;display:flex;flex-direction:column}
  nav{padding:10px 14px;overflow:auto;gap:4px;scrollbar-width:thin}
  nav button{background:transparent;padding-inline:10px;flex:none;transition:none}
  nav button#undo{background:#333433;margin-left:auto}
  #stage{overflow:auto;min-height:0;flex:1;display:flex;background-color:#dedbd2;background-image:radial-gradient(#96938770 .85px,transparent .85px);background-size:18px 18px;overscroll-behavior:contain}
  canvas{display:block;flex:none;margin:auto;cursor:crosshair;touch-action:none;box-shadow:0 4px 18px #3a38321c}
  canvas.moving{cursor:grab}canvas.moving:active{cursor:grabbing}
  .bottom{min-height:58px;padding:10px 16px;justify-content:space-between}
  #hint{max-width:530px}
  #zoom{min-width:48px;text-align:center;font-size:13px;font-variant-numeric:tabular-nums}
  aside{border-left:1px solid var(--edge);display:flex;flex-direction:column;padding:17px 18px;gap:14px;min-height:0;overflow:auto}
  label{display:block;font-size:13px;color:var(--secondary);min-width:0;flex:1}
  input{padding:10px 9px;width:100%;margin-top:5px;font-size:16px;color:#f6f5ef;border-color:#494945}
  #facts{line-height:1.55}
  strong{display:block;letter-spacing:-.04em;font-size:27px;font-weight:550;font-variant-numeric:tabular-nums}
  #list{min-height:68px;overflow:auto;scrollbar-width:thin;border-top:1px solid var(--edge);flex:1}
  #list .row{padding-block:8px;border-bottom:1px solid #ffffff0f;font-variant-numeric:tabular-nums;font-size:13px;justify-content:space-between}
  #list .row small{font-size:12px}
  #list .row button{min-height:24px;padding:0 5px}
  #status,#notice{font-size:13px;display:block;line-height:1.4;color:#face94}
  #status.done{color:#abdcca}
  #notice:empty{display:none}
  .actions{display:grid;gap:7px}
  .actions button,.card button{min-height:42px}
  .actions .primary{font-size:14px}
  #editor .row.tools{gap:6px;flex-wrap:wrap}
  #editor .tools button{padding-inline:9px;min-height:32px}
  section.dragging{box-shadow:inset 0 0 0 3px var(--accent)}
  @media(max-width:850px) {
    #editor{display:flex;flex-direction:column;overflow:auto}
    .work{flex:1 0 max(280px,44dvh)}
    aside{border-left:none;border-top:1px solid var(--edge);padding:10px 13px 15px;overflow:visible;flex:none;gap:9px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center}
    .inputs,.actions,#status{grid-column:1/-1}
    .actions{display:flex}.actions button:first-child{flex:1}
    #list{display:none}
    #editor .row.tools{justify-content:flex-end}
    #editor .tools button{min-height:36px;padding:6px 9px}
    #editor #facts{font-size:12px}strong{font-size:19px}
    .bottom{padding:8px 12px;gap:4px;min-height:58px}
    #hint{font-size:12px}
    nav{padding:6px 8px;gap:2px}
    nav button{padding:6px 9px}
    nav button#undo{position:sticky;right:0}
    h2{font-size:17px}
    header{padding:9px 12px}
    header h2{margin-right:auto}
    header small{display:none}
    #zoom{min-width:40px}
    .actions{position:sticky;bottom:0;background:#202121;padding-block:4px}
    .card{padding:20px 14px}
  }
  @media(max-width:575px) {
    nav{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;}
    nav button{padding-inline:3px}
    nav button#undo{position:static;grid-column:span 2;margin:0}
    .work{flex-basis:max(312px,48dvh)}
  }
  @media(max-width:440px) {
    .actions button{padding-inline:8px}
    #editor .row.tools{flex-direction:column;align-items:stretch}
    .card .row{flex-wrap:wrap;justify-content:center}
    .bottom .row{gap:3px}
    header .label{display:none}
  }
</style>
<section>
<header><h2>Обмер квартиры</h2><small>Снимок остаётся на устройстве</small>
<button type="button" id="change" hidden>Другая схема</button>
<button type="button" class="icon clear" id="close" aria-label="Закрыть обмер">×</button></header>
<input hidden id="source" type="file" accept=".jpg,.jpeg,.png,.webp,.svg">
<div id="empty"><div class="card">
<svg viewBox="0 0 146 90" fill="none" stroke="#f8bc6f" stroke-width="3">
<path d="M17 59V9H44M63 9H128V80H17V68M80 9V24M80 39V80M80 45H98M111 45H128"/>
<path stroke="#b3a68f" stroke-width="1.2" d="M80 24H95Q95 39 80 39 M111 45V58Q98 58 98 45 M17 59H8M17 68H8 M44 9V15H63V9"/>
<circle cx="17" cy="9" r="3" fill="#222"/><circle cx="128" cy="80" r="3" fill="#222"/>
</svg>
<h2>Загрузите план квартиры</h2>
<p>Перетащите схему сюда. Отметьте одну известную длину и проверьте стены и проёмы.</p>
<div class="row"><button id="pick" class="primary">Выбрать файл</button><button id="example">Пример на 40 м²</button></div>
<small>PNG, JPEG, WebP до 16 МБ · простой SVG до 2 МБ</small>
</div></div>
<div id="editor" hidden>
<div class="work">
<nav aria-label="Разметка"></nav>
<div id="stage"><canvas aria-label="Обводка схемы"></canvas></div>
<div class="bottom">
<small id="hint"></small>
<div class="row"><button id="out" class="icon" aria-label="Уменьшить">−</button><button id="zoom" class="clear" aria-label="Уместить схему">100%</button><button class="icon" id="in" aria-label="Увеличить">+</button></div>
</div></div>
<aside>
<div class="row inputs">
<label>Отрезок, м<input type="number" step="any" inputmode="decimal" id="meters" min="0.05" max="1000" placeholder="Напр. 4"></label>
<label>Потолок, м<input type="number" step="any" inputmode="decimal" id="height" min="2.1" max="100" value="2.8"></label>
</div>
<div><strong id="area"></strong><div id="facts"></div></div>
<div class="row tools"><button id="auto">Найти стены</button><button id="clear" class="clear">Очистить</button></div>
<div id="list"></div>
<output id="status" aria-live="polite"></output>
<div class="actions"><button id="apply" class="primary">Открыть в Studio</button><button id="save">Скачать JSON</button></div>
</aside>
</div>
<output id="notice" role="alert" style="padding:10px 18px"></output>
</section>`

function paint(canvas, source, data, answer, factor, pending, ghost, mode) {
  const c = canvas.getContext('2d')
  c.drawImage(source, 0, 0)
  const px = canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  function segment(a, b, col, n = 3) {
    c.strokeStyle = col
    c.lineWidth = n * px
    c.beginPath()
    c.moveTo(...a)
    c.lineTo(...b)
    c.stroke()
  }
  function dot(point, col) {
    c.fillStyle = col
    c.strokeStyle = 'white'
    c.lineWidth = 1.5 * px
    c.beginPath()
    c.arc(...point, 4 * px, 0, Math.PI * 2)
    c.fill()
    c.stroke()
  }
  function label(p, text, bg) {
    c.font = '600 ' + Math.max(0.5, 12 * px) + 'px system-ui'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const w = c.measureText(text).width + 14 * px
    const x = clamp(p[0], w / 2, canvas.width - w / 2),
      y = clamp(p[1], 11 * px, canvas.height - 11 * px)
    c.fillStyle = bg
    c.beginPath()
    c.roundRect(x - w / 2, y - 10 * px, w, 20 * px, 5 * px)
    c.fill()
    c.fillStyle = 'white'
    c.fillText(text, x, y)
  }
  function room([x, y, r, b], i) {
    c.fillStyle = '#edb96229'
    c.strokeStyle = colors.room
    c.lineWidth = 2 * px
    c.fillRect(x, y, r - x, b - y)
    c.strokeRect(x, y, r - x, b - y)
    const w = (r - x) / px,
      h = (b - y) / px
    const title = i == null ? '' : String(i + 1).padStart(2, '0')
    const area = factor ? f((r - x) * (b - y) * factor ** 2) + ' м²' : ''
    if (w > 32 && h > 25)
      label(
        [(x + r) / 2, (y + b) / 2],
        w > 105 && area ? [title, area].filter(Boolean).join('  ·  ') : title || area,
        '#302b24dd',
      )
  }
  data.rectangles.forEach(room)
  data.gaps.forEach((g, i) => {
    const [a, b] = g
    const col = answer.rejected?.has(i) ? colors.bad : colors[typeOf(g, data.rectangles)]
    segment(a, b, 'white', 8)
    segment(a, b, col, 5)
    dot(a, col)
    dot(b, col)
  })
  function line(a, b, col, txt) {
    segment(a, b, 'white', 4)
    segment(a, b, col, 2)
    dot(a, col)
    dot(b, col)
    if (txt) label(mid(a, b), txt, col)
  }
  if (data.line && (!pending || mode !== 'scale'))
    line(...data.line, colors.scale, factor ? f(distance(...data.line) * factor) + ' м' : '? м')
  if (pending) {
    const col = colors[mode]
    if (ghost) {
      c.setLineDash([5 * px, 4 * px])
      if (mode === 'room') room(rectangle(pending, ghost))
      else
        line(
          pending,
          ghost,
          col,
          factor && mode !== 'scale' ? f(distance(pending, ghost) * factor) + ' м' : null,
        )
      c.setLineDash([])
    }
    dot(pending, col)
  }
}

function rectangle(a, b) {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
}
function save(plan) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(plan, null, 2) + '\n'], { type: 'application/json' }))
  a.download = 'plan.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

export async function openTrace(file, replace) {
  const dialog = document.createElement('dialog')
  dialog.className = 'loft5-trace'
  dialog.setAttribute('aria-label', 'Обмер квартиры')
  dialog.style.cssText =
    'padding:0;border:1px solid #484947;border-radius:14px;max-width:100vw;max-height:100dvh;width:min(680px,98vw);height:min(490px,96dvh);background:#202121;box-shadow:0 12px 64px #0007;color:#fff;overflow:hidden'
  const backdrop = document.createElement('style')
  backdrop.textContent =
    'dialog.loft5-trace::backdrop{background:#121313b5} @media(max-width:850px){dialog.loft5-trace{border-radius:0!important;height:100dvh!important;width:100vw!important}}'
  const host = document.createElement('div')
  host.style.height = '100%'
  dialog.append(backdrop, host)
  const root = host.attachShadow({ mode: 'open' })
  root.innerHTML = view
  const get = (id) => root.getElementById(id)
  const canvas = root.querySelector('canvas'),
    stage = get('stage'),
    nav = root.querySelector('nav')
  const history = [],
    buttons = {}
  let data = blank(),
    source,
    answer = {},
    pending,
    ghost,
    drag,
    zoom = 1,
    mode = 'scale',
    generation = 0,
    projectId
  const density = () => canvas.width / Math.max(1, canvas.getBoundingClientRect().width)
  const scale = () =>
    data.line && get('meters').valueAsNumber > 0 ? get('meters').valueAsNumber / distance(...data.line) : 0
  const draw = () => source && paint(canvas, source, data, answer, scale(), pending, ghost, mode)
  const notify = (s) => (get('notice').textContent = s)
  const hint = () => (get('hint').textContent = pending && !drag ? 'Коснитесь второй точки.' : tools[mode][1])
  function fit() {
    if (!source || !stage.clientWidth) return
    const k =
      zoom * Math.min((stage.clientWidth - 24) / source.width, (stage.clientHeight - 24) / source.height)
    canvas.style.width = source.width * k + 'px'
    canvas.style.height = source.height * k + 'px'
    get('zoom').textContent = Math.round(zoom * 100) + '%'
    get('out').disabled = zoom <= 1
    get('in').disabled = zoom >= 4
    draw()
  }
  function changeZoom(next) {
    const x = (stage.scrollLeft + stage.clientWidth / 2) / stage.scrollWidth
    const y = (stage.scrollTop + stage.clientHeight / 2) / stage.scrollHeight
    zoom = clamp(next, 1, 4)
    fit()
    stage.scrollLeft = stage.scrollWidth * x - stage.clientWidth / 2
    stage.scrollTop = stage.scrollHeight * y - stage.clientHeight / 2
  }
  get('in').onclick = () => changeZoom(zoom + 0.5)
  get('out').onclick = () => changeZoom(zoom - 0.5)
  get('zoom').onclick = () => changeZoom(1)
  function inspect() {
    try {
      answer = draft(data, get('meters').valueAsNumber, get('height').valueAsNumber, projectId)
    } catch {
      answer = { error: 'Проверьте границы комнат и длину известного отрезка.' }
    }
    const ok = Boolean(answer.plan) && !answer.error
    get('apply').disabled = get('save').disabled = !ok
    get('undo').disabled = !history.length && !pending
    const { rectangles, gaps } = data
    get('clear').disabled = !rectangles.length && !gaps.length
    get('area').textContent = answer.area
      ? f(answer.area) + ' м²'
      : rectangles.length
        ? 'Масштаб'
        : 'Обведите стены'
    const n = gaps.filter((g) => typeOf(g, rectangles) === 'door').length
    get('facts').textContent =
      'Комнат ' + rectangles.length + ' · Дверей ' + n + ' · Окон ' + (gaps.length - n)
    get('status').className = ok ? 'done' : ''
    get('status').textContent = answer.error || 'План готов. Проверьте двери и окна на схеме.'
    get('list').replaceChildren()
    const factor = scale()
    rectangles.forEach(([l, t, r, b], i) => {
      const row = document.createElement('div'),
        detail = document.createElement('small'),
        remove = document.createElement('button')
      row.className = 'row'
      row.append(tag(i))
      detail.textContent = factor ? f((r - l) * factor) + ' × ' + f((b - t) * factor) + ' м' : ''
      remove.className = 'clear'
      remove.textContent = '×'
      remove.setAttribute('aria-label', 'Удалить комнату ' + (i + 1))
      remove.onclick = () => change((next) => next.rectangles.splice(i, 1))
      row.append(detail, remove)
      get('list').append(row)
    })
    hint()
    draw()
  }
  function choose(key) {
    pending = null
    ghost = null
    drag = null
    mode = key
    for (const [name, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', String(name === key))
    canvas.classList.toggle('moving', key === 'pan')
    get('undo').disabled = !history.length
    notify('')
    hint()
    draw()
  }
  for (const [key, [name]] of Object.entries(tools)) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = name
    b.onclick = () => choose(key)
    b.title = tools[key][1]
    buttons[key] = b
    nav.append(b)
  }
  const undo = document.createElement('button')
  undo.id = 'undo'
  undo.textContent = 'Отменить'
  undo.setAttribute('aria-label', 'Отменить разметку')
  nav.append(undo)
  function change(fn) {
    const next = structuredClone(data)
    if (fn(next) === false) return
    history.push(data)
    if (history.length > 60) history.shift()
    data = next
    notify('')
    inspect()
  }
  undo.onclick = () => {
    if (pending) choose(mode)
    else if (history.length) data = history.pop()
    notify('')
    inspect()
  }
  get('clear').onclick = () => {
    choose('room')
    change((next) => {
      next.rectangles = []
      next.gaps = []
    })
  }
  get('auto').onclick = () => {
    choose(mode)
    try {
      const lines = auto(source)
      change((next) => Object.assign(next, lines))
    } catch {
      notify('Чёткие прямоугольники не найдены. Обведите комнаты вручную.')
    }
  }
  get('meters').oninput = get('height').oninput = inspect
  get('close').onclick = () => dialog.close()
  get('apply').onclick = async () => {
    inspect()
    if (answer.error || !answer.plan) return
    try {
      if ((await replace(answer.plan)) !== false) dialog.close()
      else notify('План не применился. Проверьте разметку.')
    } catch {
      notify('Не удалось открыть квартиру. Проверьте размеры и стыки комнат.')
    }
  }
  get('save').onclick = () => {
    inspect()
    if (!answer.error && answer.plan) save(answer.plan)
  }
  function display(image, demo = false) {
    history.length = 0
    source = image
    projectId =
      'Квартира ' +
      Array.from(crypto.getRandomValues(new Uint8Array(4)), (x) => x.toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    data = blank()
    try {
      Object.assign(data, auto(source))
    } catch {}
    get('height').value = '2.8'
    get('meters').value = demo ? '8' : ''
    if (demo)
      data.line = [
        [50, 550],
        [850, 550],
      ]
    dialog.style.width = 'min(1280px,98vw)'
    dialog.style.height = 'min(830px,96dvh)'
    canvas.width = source.width
    canvas.height = source.height
    get('empty').hidden = true
    get('change').hidden = get('editor').hidden = false
    zoom = 1
    fit()
    choose(demo ? 'room' : 'scale')
    inspect()
  }
  async function load(input) {
    const seq = ++generation
    notify('Открываю схему…')
    try {
      const image = await sheet(input)
      if (dialog.open && seq === generation) display(image)
    } catch (error) {
      if (seq === generation) notify(error.message)
    }
  }
  get('source').onchange = (e) => {
    const f = e.target.files[0]
    e.target.value = ''
    if (f) load(f)
  }
  get('pick').onclick = get('change').onclick = () => get('source').click()
  get('example').onclick = () => {
    generation++
    display(example(), true)
  }
  const region = root.querySelector('section')
  region.ondragover = (e) => {
    e.preventDefault()
    region.classList.add('dragging')
  }
  region.ondragleave = () => region.classList.remove('dragging')
  region.ondrop = (e) => {
    e.preventDefault()
    region.classList.remove('dragging')
    if (e.dataTransfer?.files[0]) load(e.dataTransfer.files[0])
  }

  function position(e) {
    const b = canvas.getBoundingClientRect()
    const p = [
      clamp(Math.round(((e.clientX - b.left) * canvas.width) / b.width), 0, canvas.width),
      clamp(Math.round(((e.clientY - b.top) * canvas.height) / b.height), 0, canvas.height),
    ]
    if (e.altKey || !['scale', 'room'].includes(mode)) return p
    const radius = (e.pointerType === 'touch' ? 11 : 7) * density()
    return axes(data.rectangles, p, Math.min(radius, scale() && mode === 'room' ? 0.22 / scale() : Infinity))
  }
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    notify('')
    drag = {
      again: Boolean(pending),
      x: e.clientX,
      y: e.clientY,
      left: stage.scrollLeft,
      top: stage.scrollTop,
    }
    if (mode === 'pan') return
    pending ??= position(e)
    get('undo').disabled = false
    draw()
  }
  canvas.onpointermove = (e) => {
    if (!e.isPrimary) return
    if (mode === 'pan') {
      if (drag) {
        stage.scrollLeft = drag.left + drag.x - e.clientX
        stage.scrollTop = drag.top + drag.y - e.clientY
      }
      return
    }
    if (!pending || mode === 'erase') return
    ghost = position(e)
    draw()
  }
  canvas.onpointercancel = () => {
    choose(mode)
  }
  canvas.onpointerup = (e) => {
    if (!e.isPrimary || !drag) return
    const { again } = drag
    drag = null
    if (mode === 'pan' || !pending) return
    const start = pending,
      end = position(e)
    const length = distance(start, end)
    if (!again && length < 4 * density() && ['room', 'scale'].includes(mode)) {
      ghost = null
      hint()
      draw()
      return
    }
    pending = null
    ghost = null
    const tolerance = (e.pointerType === 'touch' ? 18 : 12) * density()
    if (mode === 'scale') {
      if (length < 3) notify('Увеличьте отрезок для точности.')
      else {
        change((next) => {
          next.line = [start, end]
        })
        if (!scale()) get('meters').focus({ preventScroll: true })
      }
    } else if (mode === 'room') {
      if (Math.abs(start[0] - end[0]) < 3 || Math.abs(start[1] - end[1]) < 3)
        notify('Отметьте два противоположных угла.')
      else if (data.rectangles.length >= 128) notify('Вместится до 128 комнат.')
      else change((next) => next.rectangles.push(rectangle(start, end)))
    } else if (mode === 'door' || mode === 'window') {
      const gap = gapAt(data.rectangles, start, end, mode, tolerance, (mode === 'door' ? 0.9 : 1.4) / scale())
      if (!gap)
        notify(
          scale()
            ? 'Попробуйте ближе к стене.'
            : 'Сначала установите масштаб или проведите по ширине проёма.',
        )
      else if (data.gaps.length >= 256) notify('Вместится до 256 проёмов.')
      else change((next) => next.gaps.push(gap))
    } else if (mode === 'erase') change((next) => eraseAt(next, start, tolerance))
    inspect()
  }
  dialog.onkeydown = (e) => {
    e.stopPropagation()
    if (e.key === 'Escape' && pending) {
      e.preventDefault()
      choose(mode)
    }
    if (e.ctrlKey || e.metaKey) {
      if (e.code === 'KeyZ' && root.activeElement?.tagName !== 'INPUT') {
        e.preventDefault()
        undo.click()
      }
      if (e.code === 'KeyS') {
        e.preventDefault()
        get('save').click()
      }
    }
  }
  const observer = new ResizeObserver(fit)
  dialog.addEventListener(
    'close',
    () => {
      generation++
      observer.disconnect()
      source = undefined
      canvas.width = canvas.height = 0
      dialog.remove()
    },
    { once: true },
  )
  document.body.append(dialog)
  dialog.showModal()
  observer.observe(stage)
  if (file) await load(file)
  else get('pick').focus()
  return dialog
}
