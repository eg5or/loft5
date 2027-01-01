import { seedFor, tau } from './collection-mesh.js'

type Canvas = CanvasRenderingContext2D

/** An ink landscape. Draw at the resolution of the print, including the small
 * proofs on the table. All the pigment and silhouettes are baked once. */
export function lake(c: Canvas, w: number, h: number, seed?: number) {
  const rand = seedFor('lake', seed),
    sun = w * 0.673,
    line = h * 0.7
  c.save()
  const sky = c.createLinearGradient(0, 0, 0, line)
  sky.addColorStop(0, '#d3b288')
  sky.addColorStop(0.55, '#f2d6a5')
  sky.addColorStop(1, '#e6b278')
  c.fillStyle = sky
  c.fillRect(0, 0, w, h)
  c.beginPath()
  c.arc(sun, h * 0.337, 0.171 * h, 0, tau)
  c.fillStyle = '#d46036'
  c.fill()
  c.fillStyle = '#fff6db45'
  for (let i = 0; i < w / 6; i++)
    c.fillRect(
      w * (rand() - 0.07),
      h * (0.17 + rand() * 0.31),
      w * (0.03 + rand() * 0.16),
      h * rand() * 0.009,
    )

  // A coarse silhouette, subdivided with progressively finer rock fractures.
  function ridge(knots: number[], colour: string, relief: number, pines = 0) {
    let y = knots.map((v) => v * h)
    for (let step = h * relief; y.length < w; step *= 0.56) {
      const next = new Array<number>(y.length * 2 - 1)
      for (let i = 0; i < y.length; i++) {
        next[2 * i] = y[i]
        if (i) next[2 * i - 1] = (y[i] + y[i - 1]) / 2 + step * (rand() - 0.5)
      }
      y = next
    }
    const dx = w / (y.length - 1)
    c.fillStyle = colour
    c.beginPath()
    c.moveTo(0, line)
    for (let i = 0; i < y.length; i++) c.lineTo(i * dx, y[i] - (pines ? rand() * pines * h : 0))
    c.lineTo(w, line)
    c.closePath()
    c.fill()
    c.save()
    c.clip()
    for (let i = 0; i < y.length - 4; i += 2) {
      const x = i * dx,
        a = y[i],
        lit = y[i + 4] < a
      const length = h * (0.006 + rand() * (pines ? 0.036 : 0.18))
      c.fillStyle = lit ? '#fff1be32' : '#16233028'
      c.beginPath()
      c.moveTo(x, a)
      c.lineTo(x + dx * (pines ? 2 : 6), a)
      c.lineTo(x + (pines ? 0 : lit ? -0.75 : 0.61) * length, a + length)
      c.fill()
    }
    c.restore()
  }
  ridge([0.46, 0.32, 0.49, 0.33, 0.46, 0.4, 0.54, 0.32, 0.45], '#c08e69', 0.1)
  ridge([0.41, 0.29, 0.16, 0.39, 0.3, 0.48, 0.57, 0.49, 0.38, 0.45, 0.32], '#768080', 0.08)
  ridge([0.32, 0.45, 0.44, 0.54, 0.61, 0.68, 0.58, 0.55, 0.4], '#475f65', 0.05, 0.014)
  ridge([0.43, 0.53, 0.61, 0.65, 0.73, 0.71, 0.68, 0.61, 0.56], '#263e44', 0.029, 0.022)
  const water = c.createLinearGradient(0, line, 0, h)
  water.addColorStop(0, '#c6b995')
  water.addColorStop(0.74, '#56777b')
  water.addColorStop(1, '#234249')
  c.fillStyle = water
  c.fillRect(0, line, w, h - line)
  for (let i = 0; i < w; i++) {
    const t = rand(),
      glint = i % 4 === 0
    const x = glint ? sun + (rand() - 0.5) * (0.07 + 0.14 * t) * w : rand() * w
    c.fillStyle = glint ? '#ffdb8d9f' : i % 2 ? '#f2e5be75' : '#1c404952'
    c.fillRect(
      x - w * 0.017,
      line + t * (h - line),
      w * (rand() * 0.048 + 0.005),
      h * (0.001 + 0.004 * rand()),
    )
  }
  c.translate(0, h)
  c.fillStyle = '#182f32'
  c.beginPath()
  c.moveTo(0, 0)
  c.lineTo(0, -h * 0.284)
  c.lineTo(w * 0.24, -h * 0.204)
  c.lineTo(w * 0.43, -h * 0.168)
  c.lineTo(w * 0.183, -h * 0.108)
  c.lineTo(w * 0.52, 0)
  c.fill()
  for (let i = 0; i < w / 9; i++) {
    const u = rand(),
      a = (1 - u) * h * (0.016 + rand() ** 3 * 0.28)
    const x = w * 0.39 * u,
      y = h * (-0.25 + 0.089 * u)
    c.fillStyle = i % 3 ? '#1d3334' : '#295054'
    c.beginPath()
    c.moveTo(x, y - a)
    c.lineTo(x - a * 0.103, y)
    c.lineTo(x + a * 0.094, y)
    c.fill()
  }
  c.strokeStyle = '#2c3736'
  c.lineWidth = h * 0.003
  for (let i = 0; i < 6; i++) {
    const x = w * (0.42 + i * 0.026),
      y = h * (-0.846 + rand() * 0.06),
      a = (rand() + 0.5) * h * 0.011
    c.beginPath()
    c.moveTo(x - a, y - 0.58 * a)
    c.quadraticCurveTo(x, y - 0.45 * a, x, y)
    c.quadraticCurveTo(x, y - 0.4 * a, x + a, y - 0.31 * a)
    c.stroke()
  }
  c.restore()
}

/** Vintage wool runner, composed of concentric bands and a stepped rosette.
 * The shorter edge sets the stitch pitch. Fit full repeats along each side. */
export function heirloom(c: Canvas, w: number, h: number, id: string, seed?: number) {
  const rand = seedFor('wool/' + id, seed)
  const night = '#253844',
    indigo = '#385b5d',
    madder = '#a64b34',
    wine = '#70372d',
    sand = '#c99f66',
    ivory = '#e9cea1'
  const unit = Math.min(w, h) / 100
  c.save()
  c.scale(unit, unit)
  const width = w / unit,
    height = h / unit
  const band = (margin: number, color: string) => {
    c.fillStyle = color
    c.fillRect(margin, margin, width - margin * 2, height - margin * 2)
  }
  const star = (x: number, y: number, r: number, ink: string, rounds = 8) => {
    c.fillStyle = ink
    c.beginPath()
    for (let i = 0; i < rounds * 2; i++) {
      const a = (i * Math.PI) / rounds,
        d = i % 2 ? r * 0.56 : r
      c.lineTo(x + d * Math.cos(a), y + d * Math.sin(a))
    }
    c.closePath()
    c.fill()
  }
  band(0, wine)
  band(0.63, sand)
  band(1.09, night)
  band(2.84, ivory)
  band(3.35, madder)
  band(4.05, night)
  band(10.03, sand)
  band(10.54, wine)
  band(12.32, ivory)
  band(12.89, indigo)
  band(13.71, '#ba7950')
  band(14.03, madder)
  for (let side = 0; side < 4; side++) {
    c.save()
    c.translate(side === 1 || side === 2 ? width : 0, side > 1 ? height : 0)
    c.rotate((side * Math.PI) / 2)
    const length = side % 2 ? height : width
    const count = Math.round((length - 14) / 8.57),
      step = (length - 14) / count
    for (let i = 0; i < count; i++) {
      const x = 7 + i * step
      star(x, 7, 3.05, i % 2 ? sand : ivory)
      star(x, 7, 1.92, i % 2 ? indigo : madder)
      star(x, 7, 0.76, ivory, 4)
      c.fillStyle = indigo
      c.beginPath()
      c.moveTo(x + step * 0.5, 4.66)
      c.lineTo(x + step * 0.74, 7)
      c.lineTo(x + step * 0.5, 9.34)
      c.lineTo(x + step * 0.26, 7)
      c.fill()
      star(x + step * 0.5, 7, 0.82, sand, 4)
    }
    for (const [margin, tint] of [
      [1.94, sand],
      [11.4, ivory],
    ] as const) {
      const n = Math.round((length - 2 * margin) / 2.65)
      for (let i = 0; i < n; i++)
        star(margin + ((length - 2 * margin) * i) / n, margin, 0.96, i % 2 ? tint : '#b47040', 4)
    }
    c.restore()
  }
  const nx = Math.max(2, Math.round((width - 28) / 15)),
    ny = Math.max(2, Math.round((height - 28) / 15))
  const dx = (width - 28) / nx,
    dy = (height - 28) / ny
  for (let row = 0; row < ny; row++) {
    for (let col = 0; col < nx; col++) {
      const x = 14 + (col + 0.5) * dx,
        y = 14 + (row + 0.5) * dy
      const pale = (row + col) % 2 === 0
      star(x, y, 0.476 * Math.min(dx, dy), pale ? sand : wine, 4)
      star(x, y, 4.7, pale ? wine : indigo)
      star(x, y, 3.44, pale ? night : sand)
      star(x, y, 1.89, pale ? ivory : wine, 4)
      if (col && row) {
        star(x - dx / 2, y - dy / 2, 3.64, wine)
        star(x - dx / 2, y - dy / 2, 2.57, sand)
        star(x - dx / 2, y - dy / 2, 1.52, indigo)
      }
    }
  }
  c.restore()
  // Broken threads and faded rows across the dyed yarn.
  for (let i = 0; i < (w * h) / 132; i++) {
    c.fillStyle = i % 2 ? '#ffe9b523' : '#36231824'
    c.fillRect(rand() * w, rand() * h, 2 + rand() * 24, 1 + rand() * 2)
  }
}

/** One shared cut-out for two overlapping contact prints and a 35 mm strip.
 * All shadows, perforations and tiny negatives are part of the same texture. */
export function contactPrints(c: Canvas, seed?: number) {
  function print(x: number, y: number, angle: number, coast: boolean) {
    c.save()
    c.translate(x, y)
    c.rotate(angle)
    c.fillStyle = '#5c4335'
    c.fillRect(-51, -62, 107, 129)
    c.fillStyle = coast ? '#efe3cb' : '#fff3d9'
    c.fillRect(-53, -64, 106, 128)
    c.translate(-47, -58)
    c.beginPath()
    c.rect(0, 0, 94, 94)
    c.clip()
    if (coast) lake(c, 94, 94, seed)
    else {
      const rand = seedFor('skyline', seed)
      const sky = c.createLinearGradient(0, 0, 0, 84)
      sky.addColorStop(0, '#2e4255')
      sky.addColorStop(1, '#ffa96b')
      c.fillStyle = sky
      c.fillRect(0, 0, 94, 94)
      for (let i = 0; i < 10; i++) {
        const h = i === 6 ? 26 : 40 + rand() * 36
        c.fillStyle = i % 2 ? '#37353c' : '#18222d'
        c.fillRect(i * 10, h, 10, 94 - h)
        c.fillRect(i * 10 + 3, h - 4, 5, 5)
        for (let row = h + 4; row < 94; row += 4) {
          c.fillStyle = '#ffcb76'
          for (let j = 1; j < 9; j += 3) if (rand() > 0.7) c.fillRect(i * 10 + j, row, 2, 2)
        }
      }
    }
    c.restore()
  }
  print(83, 104, -0.21, false)
  print(184, 96, 0.17, true)
  c.save()
  c.translate(138, 202)
  c.rotate(-0.15)
  c.fillStyle = '#4b281e'
  c.fillRect(0, 0, 196, 42)
  for (let i = 0; i < 32; i++) {
    c.fillStyle = '#ba8b5a'
    c.fillRect(i * 6 + 3, 3, 3, 3)
    c.fillRect(i * 6 + 3, 36, 3, 3)
  }
  for (let i = 0; i < 4; i++) {
    const x = 4 + 48 * i
    c.fillStyle = '#231e1a'
    c.fillRect(x, 8, 44, 26)
    c.fillStyle = '#b76632'
    c.beginPath()
    c.moveTo(x, 34)
    c.lineTo(x, 22 + i * 2)
    c.lineTo(x + 12, 12 + i * 3)
    c.lineTo(x + 27, 24)
    c.lineTo(x + 44, 18 - i * 2)
    c.lineTo(x + 44, 34)
    c.fill()
  }
  c.restore()
}
