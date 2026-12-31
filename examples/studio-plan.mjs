import { footprint, inside } from '../src/layout.ts'
import { snap } from '../src/edit.ts'

export const rooms = {
  living: 'Гостиная',
  salon: 'Зал',
  workshop: 'Мастерская',
  sunroom: 'Лоджия',
  loggia: 'Лоджия',
  hall: 'Холл',
  bath: 'Ванная',
  office: 'Кабинет',
  dressing: 'Гардеробная',
  bedroom: 'Спальня',
}
export function bounds(plan) {
  const pts = plan.rooms.flatMap((r) => [r.at, r.at.map((x, i) => x + r.size[i])])
  return [0, 1].map((i) => {
    const a = pts.map((p) => p[i]),
      low = Math.min(...a),
      high = Math.max(...a)
    return [(low + high) * 0.5, high - low]
  })
}
export function sketch(host, ui) {
  const canvas = document.createElement('canvas'),
    c = canvas.getContext('2d')
  host.append(canvas)
  const v = ui.viewport
  let drag, scale, ox, oy
  const normal = (x, z) => [x * scale + ox, z * scale + oy]
  const coord = (e) => [(e.offsetX - ox) / scale, (e.offsetY - oy) / scale]
  function draw() {
    const p = ui.plan(),
      w = host.clientWidth,
      h = host.clientHeight,
      dpr = Math.min(devicePixelRatio, 2)
    const [[cx, dx], [cz, dz]] = bounds(p)
    scale = Math.max(0.1, Math.min((w - 50) / dx, (h - 145) / dz) * v.zoom)
    ox = w / 2 - cx * scale + v.pan[0]
    oy = h / 2 + 6 - cz * scale + v.pan[1]
    canvas.width = w * dpr
    canvas.height = h * dpr
    c.scale(dpr, dpr)
    c.lineJoin = 'round'
    c.fillStyle = '#56544838'
    let d = scale * 0.5
    while (d < 16) d *= 2
    for (let i = ox % d; i < w; i += d) for (let j = oy % d; j < h; j += d) c.fillRect(i, j, 1.3, 1.3)
    function rect(x, y, a, b, r, color, stroke = '', line = 1) {
      c.beginPath()
      c.roundRect(x, y, a, b, r)
      if (color) {
        c.fillStyle = color
        c.fill()
      }
      if (stroke) {
        c.lineWidth = line
        c.strokeStyle = stroke
        c.stroke()
      }
    }
    for (const r of p.rooms) {
      const [x, y] = normal(...r.at),
        [a, b] = r.size.map((n) => n * scale)
      c.shadowColor = '#44331d26'
      c.shadowBlur = 15
      c.shadowOffsetY = 6
      rect(x, y, a, b, 1, '#fffdf7')
      c.shadowColor = 'transparent'
      rect(x, y, a, b, 0, (r.floor || '#b99771') + '42')
      const pitch = scale * (r.floorType === 'tile' ? 0.5 : 0.2)
      c.fillStyle = '#775f4413'
      for (let j = pitch; j < b; j += pitch) c.fillRect(x, y + j, a, 0.6)
      if (r.floorType === 'tile') for (let j = pitch; j < a; j += pitch) c.fillRect(x + j, y, 0.6, b)
    }
    const thick = Math.max(3, scale * 0.09)
    for (const r of p.rooms)
      rect(
        ...normal(...r.at),
        r.size[0] * scale,
        r.size[1] * scale,
        1,
        '',
        ui.selected() === r.id ? '#b46c26' : '#474843',
        thick,
      )
    function gapAt(at, width, along, glass) {
      c.save()
      c.translate(...normal(...at))
      if (!along) c.rotate(Math.PI / 2)
      const b = width * scale
      rect(-b * 0.5, -thick * 0.6, b, thick * 1.2, 0, glass ? '#c4dfe2' : '#eee3d2', glass ? '#55737a' : '')
      if (glass) rect(-b * 0.5, -0.5, b, 1, 0, '#548994')
      else {
        c.strokeStyle = '#837461'
        c.lineWidth = 1
        c.beginPath()
        c.moveTo(-b / 2, -1)
        c.lineTo(-b / 2, -b * 0.65)
        c.stroke()
        c.setLineDash([3, 3])
        c.beginPath()
        c.arc(-b / 2, 0, b * 0.65, -Math.PI / 2, 0)
        c.stroke()
      }
      c.restore()
    }
    for (const door of p.doors) {
      const r = p.rooms.find((r) => r.id === door.between[0])
      const z = door.at[1] - r.at[1]
      gapAt(door.at, door.width, Math.abs(z) < 0.001 || Math.abs(z - r.size[1]) < 0.001)
    }
    for (const a of p.windows ?? []) {
      const r = p.rooms.find((r) => r.id === a.room),
        hor = ['north', 'south'].includes(a.side)
      gapAt(
        [
          r.at[0] + (hor ? a.offset : a.side === 'east' ? r.size[0] : 0),
          r.at[1] + (!hor ? a.offset : a.side === 'south' ? r.size[1] : 0),
        ],
        a.width,
        hor,
        true,
      )
    }
    for (const r of p.rooms) {
      const [x, z] = normal(...r.at),
        a = r.size[0] * scale,
        b = r.size[1] * scale
      const name = Object.hasOwn(rooms, r.id) ? rooms[r.id] : r.id
      c.fillStyle = '#62584b'
      c.textAlign = 'center'
      c.font = '600 ' + Math.min(14, Math.max(9, scale * 0.2)) + 'px system-ui'
      const wide = Math.min(a - 8, Math.max(43, c.measureText(name).width + 8))
      const plots = p.objects.map((o) => footprint(o))
      // Keep every label on a free part of the floor, even on a narrow phone.
      let label
      for (const size of [29, 14]) {
        for (const y of [0.5, 0.36, 0.66, 0.23, 0.78, 0.13, 0.86]) {
          for (const t of [0.5, 0.31, 0.69, 0.15, 0.85]) {
            const u = a * t,
              v = b * y
            if (u < wide / 2 + 2 || u > a - wide / 2 - 2 || v < size / 2 + 2 || v > b - size / 2 - 2) continue
            if (
              plots.some(
                (o) =>
                  Math.abs(x + u - o.x * scale - ox) < (o.width * scale + wide) * 0.5 &&
                  Math.abs(z + v - o.z * scale - oy) < (o.depth * scale + size) * 0.5,
              )
            )
              continue
            label = [x + u, z + v, size]
            break
          }
          if (label) break
        }
        if (label) break
      }
      if (!label) continue
      const [lx, lz, size] = label
      c.fillText(name, lx, lz + (size === 29 ? -3 : 3), wide)
      if (size === 29) {
        c.font = '11px system-ui'
        c.fillText((r.size[0] * r.size[1]).toFixed(1) + ' м²', lx, lz + 12, wide)
      }
    }
    for (const o of p.objects) {
      const [w, , d] = o.size.map((n) => n * scale),
        s = o.id === ui.selected(),
        asset = o.asset || ''
      c.save()
      c.translate(...normal(...(drag?.id === o.id ? drag.pos : o.at)))
      c.rotate(((o.yaw || 0) * Math.PI) / 180)
      const circle = asset.startsWith('plant.') || asset.endsWith('.round') || o.type === 'lamp'
      const fill =
        o.color || (o.type === 'sofa' ? '#d8c6b0' : asset.startsWith('appliance.') ? '#6a7272' : '#ba9471')
      c.shadowColor = '#2f251c38'
      c.shadowOffsetY = 2
      c.shadowBlur = 4
      rect(-w / 2, -d / 2, w, d, circle ? 100 : Math.min(w, d) * 0.11, fill, '#564735aa')
      c.shadowColor = 'transparent'
      if (asset.startsWith('plant.')) {
        for (let i = 0; i < 9; i++) {
          c.rotate(2.42)
          c.beginPath()
          c.ellipse(0, w * 0.29, w * 0.135, w * (0.27 + 0.11 * (i % 3)), 0.27, 0, 7)
          c.fillStyle = ['#48693e', '#799254', '#596f48'][i % 3]
          c.fill()
        }
      } else if (o.type === 'lamp')
        rect(-w * 0.26, -d * 0.26, w * 0.52, d * 0.52, 90, o.on ? '#fff5b4' : '#c6af8a')
      else if (o.type === 'sofa' || asset.startsWith('bed.')) {
        const n = asset.startsWith('bed.') ? 2 : Math.ceil(o.size[0] / 1.1)
        for (let i = 0; i < n; i++)
          rect(
            w * (-0.4 + (i * 0.8) / n),
            -d * 0.29,
            (w * 0.79) / n,
            d * 0.67,
            3,
            '#ffffff3b',
            '#65584a80',
            0.8,
          )
        rect(-w * 0.4, -d * 0.43, w * 0.8, d * 0.17, 4, '#ffffff63', '#65584a80', 0.7)
      } else if (!circle) {
        rect(-w * 0.4, d * 0.25, w * 0.8, d * 0.14, 1, '#36261e26')
      }
      if (s) {
        rect(-w / 2 - 3, -d / 2 - 3, w + 6, d + 6, 3, '', '#d16c18', 2)
        for (const i of [-1, 1])
          for (const j of [-1, 1])
            rect(i * (w / 2 + 3) - 2.5, j * (d / 2 + 3) - 2.5, 5, 5, 2, 'white', '#bf5d11')
      }
      c.restore()
    }
    // Carry the preview along with its support while dragging the furniture.
    const support = drag?.item && !drag.item.kind ? footprint(drag.item) : null
    for (const o of p.props ?? []) {
      let center = o.at
      if (drag?.id === o.id) center = drag.pos
      else if (
        support &&
        Math.abs((o.y || 0) - drag.item.size[1]) < 0.001 &&
        Math.abs(o.at[0] - support.x) <= support.width / 2 &&
        Math.abs(o.at[1] - support.z) <= support.depth / 2
      )
        center = o.at.map((x, i) => x + drag.pos[i] - drag.item.at[i])
      const [x, z] = normal(...center),
        w = Math.max(7, o.size[0] * scale),
        d = Math.max(7, o.size[2] * scale),
        round = ['bottle', 'mug', 'box'].includes(o.kind)
      if (ui.selected() === o.id)
        rect(x - w / 2 - 3, z - d / 2 - 3, w + 6, d + 6, round ? 40 : 4, '#fff6d8', '#c85e12', 2)
      rect(x - w / 2, z - d / 2, w, d, round ? 40 : 1, o.color || '#403631', '#fffefa', 1.2)
      if (o.kind === 'camera') rect(x - w * 0.2, z - d * 0.62, w * 0.4, d * 0.35, 1, '#615f5b')
      if (o.kind === 'mug') rect(x + w * 0.23, z - d * 0.14, w * 0.29, d * 0.32, 1, '', '#fffdf4', 1.2)
    }
    c.save()
    const start = drag?.start && ui.placing() ? drag.start : p.spawn
    c.translate(...normal(...start.at))
    c.rotate(((start.yaw || 0) * Math.PI) / 180)
    if (ui.placing()) {
      const r = Math.max(54, Math.min(138, scale * 1.6))
      c.beginPath()
      c.moveTo(0, 0)
      c.arc(0, 0, r, -Math.PI * 0.71, -Math.PI * 0.29)
      c.closePath()
      const beam = c.createRadialGradient(0, 0, 3, 0, 0, r)
      beam.addColorStop(0, '#006c62aa')
      beam.addColorStop(1, '#117f7308')
      c.fillStyle = beam
      c.fill()
      c.beginPath()
      c.moveTo(0, -12)
      c.lineTo(0, -r)
      c.lineWidth = 1.5
      c.strokeStyle = '#236959'
      c.stroke()
    }
    c.beginPath()
    c.moveTo(0, -11)
    c.lineTo(8, 8)
    c.lineTo(0, 5)
    c.lineTo(-8, 8)
    c.closePath()
    c.fillStyle = '#257971'
    c.fill()
    c.strokeStyle = '#fffffc'
    c.lineWidth = 1.6
    c.stroke()
    c.restore()
    document.getElementById('fit').textContent = Math.round(v.zoom * 100) + '%'
  }
  const at = (pt) => {
    let best,
      nearest = Infinity
    for (const o of ui.plan().props ?? []) {
      const dx = Math.abs(o.at[0] - pt[0]),
        dz = Math.abs(o.at[1] - pt[1])
      if (dx > Math.max(6 / scale, o.size[0] / 2) || dz > Math.max(6 / scale, o.size[2] / 2)) continue
      const distance = dx * dx + dz * dz
      if (distance < nearest) {
        nearest = distance
        best = o
      }
    }
    return (
      best ??
      ui.plan().objects.find((o) => {
        const b = footprint(o)
        return Math.abs(b.x - pt[0]) <= b.width / 2 && Math.abs(b.z - pt[1]) <= b.depth / 2
      })
    )
  }
  canvas.onpointerdown = (e) => {
    if (drag || e.button !== 0) return
    const p = coord(e),
      item = ui.placing() ? null : at(p),
      r = ui.plan().rooms.find((r) => inside(p, r))
    canvas.setPointerCapture(e.pointerId)
    drag = {
      id: item?.id,
      start: ui.placing()
        ? { at: p.map((x) => Math.round(x * 100) / 100), yaw: ui.plan().spawn.yaw }
        : undefined,
      click: p,
      pt: [e.clientX, e.clientY],
      pan: v.pan,
      pos: item?.at,
      item,
      room: r,
      pointer: e.pointerId,
    }
    if (item) ui.select(item.id)
    draw()
  }
  canvas.onpointermove = (e) => {
    const p = coord(e)
    if (!drag) {
      canvas.style.cursor = ui.placing() ? 'crosshair' : at(p) ? 'grab' : 'default'
      return
    }
    if (drag.pointer !== e.pointerId) return
    const x = e.clientX - drag.pt[0],
      z = e.clientY - drag.pt[1]
    if (!drag.moved && Math.hypot(x, z) < 4) return
    drag.moved = true
    if (drag.start) drag.start.yaw = Math.round((Math.atan2(x, -z) * 180) / Math.PI)
    else if (drag.item) {
      const pos = drag.item.at.map((v, i) => v + p[i] - drag.click[i])
      const r = ui.plan().rooms.find((r) => inside(pos, r)) || drag.room
      drag.pos = drag.item.kind
        ? pos.map((v) => Math.round(v * 100) / 100)
        : snap(r, drag.item, pos, ui.snap() && !e.altKey ? 0.05 : 0)
    } else v.pan = [drag.pan[0] + x, drag.pan[1] + z]
    draw()
  }
  canvas.onpointerup = (e) => {
    if (!drag || drag.pointer !== e.pointerId) return
    const { id, moved, pos, room, start } = drag
    drag = null
    if (start) {
      if (ui.placing()) ui.moveEntry(start)
    } else if (id && moved) ui.patch('Перемещение', { at: pos })
    else if (!id && !moved && room) ui.select(room.id)
    draw()
  }
  canvas.onlostpointercapture = () => {
    if (drag) {
      drag = null
      draw()
    }
  }
  function zoom(factor, x = host.clientWidth / 2, y = host.clientHeight / 2) {
    if (!factor) {
      v.zoom = 1
      v.pan = [0, 0]
    } else {
      const next = Math.max(0.35, Math.min(5, v.zoom * factor)),
        gain = 1 - next / v.zoom
      v.pan = [
        v.pan[0] + gain * (x - ox - bounds(ui.plan())[0][0] * scale),
        v.pan[1] + gain * (y - oy - bounds(ui.plan())[1][0] * scale),
      ]
      v.zoom = next
    }
    draw()
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY)
  }
  const resize = new ResizeObserver(draw)
  resize.observe(host)
  draw()
  return {
    draw,
    zoom,
    dispose() {
      resize.disconnect()
      canvas.remove()
    },
  }
}
