// Standalone reports never load a resource from a network or inject project strings as markup.
export function page(heading, body, init, data) {
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
 <title>LOFT5 · ${heading}</title><style>
 :root{font:500 15px/1.5 "Helvetica Neue",Arial,sans-serif;background:#272420;color:#fffdf6;color-scheme:dark;--accent:#ffcd80;--gap:clamp(16px,3vw,48px)}
 *{box-sizing:border-box}body{max-width:1600px;margin:auto;padding:var(--gap)}header{display:flex;align-items:center;gap:12px;border-bottom:1px solid #fff2;padding-bottom:18px}
 b{font-size:28px;letter-spacing:-.06em}em,output{color:var(--accent);font-style:normal}small,figcaption,label{color:#d8d1c5}header small{margin-left:auto}h1{font-size:clamp(23px,3vw,36px);line-height:1.15;letter-spacing:-.035em;margin:28px 0 16px}
 .split{display:grid;grid-template-columns:1fr minmax(245px,27%);gap:var(--gap)}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,290px),1fr));gap:22px}
 canvas,img{display:block;width:100%;height:auto;border-radius:10px}#trace{touch-action:none;cursor:crosshair;outline-offset:3px}
 button,input,select{background:#ffffff0b;border:1px solid #ffffff36;color:inherit;font:inherit;border-radius:10px;padding:8px 12px;max-width:100%}input,select{width:100%}option{color:#191713;background:#fff}
 button{cursor:pointer;border-radius:30px;font-weight:600;min-height:42px}
 button:hover{border-color:var(--accent)}button.primary{color:#272420;background:var(--accent);margin-top:14px}
 .row{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:14px;align-items:flex-end}.row label{min-width:100px;flex:1}
 label{display:block;margin-bottom:6px}label>*{margin-top:4px}figure{margin:0}figure>img{aspect-ratio:3/2;object-fit:contain;background:#161514}
 figcaption{font-size:14px;padding-top:10px}p{margin:6px 0 14px}output{display:block;padding:8px 0}#compare{position:relative}#compare img+img{position:absolute;inset:0;height:100%}
 @media(max-width:700px){.split{display:block}aside{margin-top:20px}header{font-size:13px}}
 </style><header><b>LOFT<em>5</em></b> Capture<small>Локальный проект</small></header><main><h1>${heading}</h1>${body}</main>
 <script type="application/json" id="data">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>
 <script>const el=id=>document.getElementById(id);
 function download(name,data){
   const a=document.createElement('a'); const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
   a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
 }
 (${init})(JSON.parse(el('data').textContent))</script></html>`
}

export function tracer(image, trace, cfg, labels = []) {
  return page(
    'Обмер плана',
    `
 <div class="split">
 <section>
 <div class="row"><label>Режим<select id="mode">
 <option value="scale">Масштаб</option><option value="scaleZ">Проверить глубину</option>
 <option value="room">Добавить комнату</option><option value="gap">Добавить проём</option>
 <option value="erase">Убрать отметку</option></select></label>
 <button id="undo">Отменить</button><button id="clear">Очистить разметку</button></div>
 <canvas id="trace" role="img" aria-label="Обводка плана"></canvas><output id="summary" aria-live="polite"></output>
 </section>
 <aside>
 <p id="help"></p>
 <div class="row"><label>Длина, м<input type="number" id="meters" min="0.05" step="0.01" value="4"></label>
 <label>Высота, м<input type="number" id="ceiling" placeholder="2.80" min="2.1" max="100" step="0.01"></label></div>
 <output id="scale"></output><small id="ocr"></small>
 <p><small>Проверяйте каждую границу. Бирюзовые отрезки внутри — двери, на фасаде — окна. Соседние стороны совмещаются с допуском 3,5 см.</small></p>
 <button class="primary" id="save">Скачать разметку</button>
 <output id="error" role="alert"></output>
 <small>Передайте corrections.json команде capture plan вместе с тем же исходником. Сам снимок в разметку не входит.</small></aside></div>`,
    function ({ preview, rectangles, gaps, cfg, labels }) {
      if (labels.length)
        el('ocr').textContent =
          'Проверьте распознанные подписи · ' +
          labels
            .slice(0, 20)
            .map((l) => l.value)
            .join(' · ')
      let start, ghost
      const canvas = el('trace'),
        ctx = canvas.getContext('2d'),
        img = new Image(),
        mode = el('mode')
      const history = []
      let data = { ...cfg, rectangles, gaps }
      if (data.height) el('ceiling').value = data.height
      function historyStep() {
        history.push(structuredClone(data))
        if (history.length > 60) history.shift()
      }
      function draw() {
        const size = Math.max(1, canvas.width / Math.max(1, canvas.getBoundingClientRect().width))
        ctx.drawImage(img, 0, 0)
        function line([x, z], [a, b], color) {
          ctx.strokeStyle = color
          ctx.beginPath()
          ctx.moveTo(x, z)
          ctx.lineTo(a, b)
          ctx.stroke()
        }
        function room([x, z, r, b], i) {
          ctx.lineWidth = 2 * size
          ctx.fillStyle = '#be682d22'
          ctx.fillRect(x, z, r - x, b - z)
          ctx.strokeStyle = '#c07031'
          ctx.strokeRect(x, z, r - x, b - z)
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillStyle = '#733308'
          ctx.font = 'bold ' + Math.ceil(13 * size) + 'px Arial'
          ctx.fillRect((x + r) / 2 - 18 * size, (z + b) / 2 - 11 * size, 36 * size, 22 * size)
          ctx.fillStyle = 'white'
          ctx.fillText('R' + (i + 1), (x + r) / 2, (z + b) / 2)
        }
        data.rectangles.forEach(room)
        ctx.lineWidth = 6 * size
        for (const [a, b] of data.gaps) line(a, b, '#008377')
        if (start && ghost) {
          if (mode.value === 'room') room([...start, ...ghost], data.rectangles.length)
          else line(start, ghost, '#236de1')
        }
        const scale = data.scaleX ?? data.scale
        el('summary').textContent =
          'Комнат ' +
          data.rectangles.length +
          ' · Проёмов ' +
          data.gaps.length +
          ' · ' +
          canvas.width +
          ' × ' +
          canvas.height
        el('scale').textContent = scale
          ? 'X  ' +
            ((1000 * scale[1]) / scale[0]).toFixed(2) +
            ' мм/пкс' +
            (data.scaleZ ? ' · Z  ' + ((1000 * data.scaleZ[1]) / data.scaleZ[0]).toFixed(2) + ' мм/пкс' : '')
          : 'Проведите линию масштаба'
      }
      mode.onchange = () => {
        el('help').textContent = {
          scale: 'Укажите известную длину и потяните от одного конца стены до другого.',
          scaleZ: 'Укажите длину второй стены вдоль вертикальной оси листа и обведите её.',
          room: 'Задайте два противоположных угла прямоугольника. Ведите по центрам стен.',
          gap: 'Проведите вдоль стены от одного края проёма до другого.',
          erase: 'Коснитесь бирюзового отрезка или центра комнаты, чтобы удалить его.',
        }[mode.value]
      }
      mode.onchange()
      img.onload = () => {
        canvas.width = img.width
        canvas.height = img.height
        draw()
      }
      img.src = preview
      const at = (e) => {
        const r = canvas.getBoundingClientRect()
        return [
          Math.round(((e.clientX - r.left) * canvas.width) / r.width),
          Math.round(((e.clientY - r.top) * canvas.height) / r.height),
        ]
      }
      canvas.onpointerdown = (e) => {
        if (!e.isPrimary) return
        canvas.setPointerCapture(e.pointerId)
        start = at(e)
        ghost = null
        el('error').textContent = ''
      }
      canvas.onpointermove = (e) => {
        if (start && e.isPrimary) {
          ghost = at(e)
          draw()
        }
      }
      canvas.onpointercancel = () => {
        start = null
        draw()
      }
      canvas.onpointerup = (e) => {
        if (!e.isPrimary || !start) return
        const [x, z] = start,
          [a, b] = at(e),
          distance = Math.hypot(x - a, z - b)
        start = null
        if (mode.value === 'erase') {
          historyStep()
          const hit = data.gaps.findIndex(
            ([[u, v], [p, q]]) =>
              Math.hypot(x - (u + p) / 2, z - (v + q) / 2) <
              Math.max(Math.hypot(u - p, v - q) / 2, (10 * canvas.width) / canvas.clientWidth),
          )
          if (hit >= 0) data.gaps.splice(hit, 1)
          else {
            const hitRoom = data.rectangles.findLastIndex(
              ([u, v, p, q]) => u <= x && x <= p && v <= z && z <= q,
            )
            if (hitRoom >= 0) {
              data.rectangles.splice(hitRoom, 1)
              data.names?.splice(hitRoom, 1)
            }
          }
        } else if (distance >= 5) {
          historyStep()
          if (mode.value === 'room' && Math.abs(x - a) > 5 && Math.abs(z - b) > 5)
            data.rectangles.push([Math.min(x, a), Math.min(z, b), Math.max(x, a), Math.max(z, b)])
          if (data.names && data.names.length < data.rectangles.length) {
            let i = data.names.length + 1
            while (data.names.includes('r' + i)) i++
            data.names.push('r' + i)
          }
          if (mode.value === 'gap')
            data.gaps.push(
              Math.abs(x - a) > Math.abs(z - b)
                ? [
                    [x, z],
                    [a, z],
                  ]
                : [
                    [x, z],
                    [x, b],
                  ],
            )
          if (mode.value === 'scale' || mode.value === 'scaleZ') {
            const m = +el('meters').value
            if (m > 0) data[mode.value === 'scale' ? 'scaleX' : 'scaleZ'] = [distance, m]
            else el('error').textContent = 'Задайте длину отрезка в метрах.'
          }
        }
        draw()
      }
      el('undo').onclick = () => {
        if (history.length) data = history.pop()
        draw()
      }
      el('clear').onclick = () => {
        historyStep()
        data.rectangles = []
        delete data.names
        data.gaps = []
        draw()
      }
      el('save').onclick = () => {
        if (!data.rectangles.length || !(data.scaleX ?? data.scale)) {
          el('error').textContent = 'Укажите масштаб и хотя бы одну комнату.'
          return
        }
        if (!el('ceiling').reportValidity()) return
        if (el('ceiling').value) data.height = +el('ceiling').value
        else delete data.height
        download('corrections.json', data)
      }
    },
    { preview: image.preview, rectangles: trace.rectangles, gaps: trace.gaps, cfg, labels },
  )
}

export function contacts({ rooms, frames, limited }) {
  return page(
    'Сопоставление кадров',
    `
 <p>Проверьте помещения, оттенки и список предметов. Подтверждённые цвета можно перенести в копию плана командой capture apply.</p>
 <div class="row"><button id="save" class="primary">Скачать решения</button><output id="summary"></output></div><div class="grid" id="frames"></div>`,
    function ({ rooms, frames, limited }) {
      const cards = []
      function element(parent, name, txt) {
        const node = document.createElement(name)
        if (txt !== undefined) node.textContent = txt
        parent.append(node)
        return node
      }
      function update() {
        const unknown = rooms.filter((id) => !cards.some(({ room }) => room.value === id))
        el('summary').textContent =
          frames.length +
          ' кадров' +
          (unknown.length ? ' · Без ракурса ' + unknown.join(', ') : ' · Все комнаты в подборке') +
          (limited ? ' · Достигнут лимит выборки' : '')
      }
      for (const frame of frames) {
        const f = element(el('frames'), 'figure')
        const img = element(f, 'img')
        img.src = frame.preview
        img.alt = 'Кадр ' + frame.id
        element(
          f,
          'figcaption',
          frame.id +
            ' · ' +
            (frame.second == null ? 'Фото' : frame.second + ' с') +
            ' · ' +
            { measured: 'Метка пользователя', estimated: 'Похожий кадр', unknown: 'Не определено' }[
              frame.status
            ],
        )
        if (frame.labels?.length) {
          element(
            f,
            'small',
            'Возможные предметы и материалы · ' +
              frame.labels
                .slice(0, 10)
                .map((l) => l.label.replaceAll('_', ' '))
                .join(', '),
          )
        }
        const label = element(f, 'label', 'Помещение')
        const room = element(label, 'select')
        room.add(new Option('Неизвестно', ''))
        for (const id of rooms) room.add(new Option(id, id))
        room.value = frame.room ?? ''
        room.onchange = update
        const row = element(f, 'div')
        row.className = 'row'
        const fields = {}
        for (const [key, name] of [
          ['wall', 'Стена'],
          ['floor', 'Пол'],
        ]) {
          const input = element(element(row, 'label', name), 'input')
          input.type = 'color'
          input.value = frame.swatches[key]
          input.style.height = '40px'
          fields[key] = input
        }
        const floorType = element(element(f, 'label', 'Материал пола'), 'select')
        for (const [v, title] of [
          ['wood', 'Дерево'],
          ['tile', 'Плитка'],
          ['concrete', 'Бетон'],
        ])
          floorType.add(new Option(title, v))
        floorType.value = frame.swatches.floorType
        const items = element(element(f, 'label', 'Мебель, детали, замечания'), 'input')
        items.placeholder = 'Что уточнить при обмере'
        const confirm = element(element(f, 'label', 'Использовать эту отделку '), 'input')
        confirm.type = 'checkbox'
        confirm.style.width = 'auto'
        confirm.onchange = () => {
          if (confirm.checked)
            for (const card of cards)
              if (card.confirm !== confirm && card.room.value === room.value) card.confirm.checked = false
        }
        cards.push({ frame, room, fields, floorType, items, confirm })
      }
      update()
      el('save').onclick = () =>
        download(
          'decisions.json',
          cards.map(({ frame, room, fields, floorType, items, confirm }) => ({
            frame: frame.id,
            room: room.value,
            items: items.value,
            apply: !!room.value && confirm.checked,
            wall: fields.wall.value,
            floor: fields.floor.value,
            floorType: floorType.value,
          })),
        )
    },
    { rooms, frames, limited },
  )
}
export function comparison(a, b, { metrics, heat }) {
  return page(
    'Сравнение с оригиналом',
    `
 <div class="split">
 <section>
 <div id="compare"><img id="a" alt="Исходник"><img id="b" alt="Рендер"></div>
 <label>Совмещение оригинала и рендера<input type="range" id="split" min="0" max="100" value="50"></label>
 <output id="ratio"></output>
 </section>
 <aside>
 <label>Различия цвета и контуров</label>
 <canvas width="96" height="64" id="heat"></canvas>
 <p id="numbers"></p>
 <small>Чем светлее участок, тем сильнее различие. Сначала выровняйте точку съёмки, затем сравните геометрию, освещение и материалы.</small>
 </aside></div>`,
    function ({ a, b, metrics, heat }) {
      el('a').src = a
      el('b').src = b
      el('split').oninput = () => {
        el('b').style.clipPath = 'inset(0 0 0 ' + el('split').value + '%)'
      }
      el('split').oninput()
      const ctx = el('heat').getContext('2d')
      for (let i = 0; i < heat.length; i++) {
        const c = heat[i]
        ctx.fillStyle =
          'rgb(' + Math.min(c * 2, 255) + ',' + Math.min(c * 1.35, 255) + ',' + Math.min(c * 0.8, 255) + ')'
        ctx.fillRect(i % 96, Math.floor(i / 96), 1, 1)
      }
      el('numbers').textContent =
        'Средняя ошибка RGB ' +
        metrics.rgbMAE +
        ' / 255. Ошибка границ ' +
        metrics.gradientMAE +
        '. Сдвиг яркости ' +
        metrics.brightnessShift +
        '.'
      if (metrics.aspectError > 0.03)
        el('ratio').textContent =
          'Пропорции кадров различаются. Для строгого сравнения выровняйте кадрирование.'
    },
    { a: a.preview, b: b.preview, metrics, heat },
  )
}
