import { seedFor, tau } from './collection-mesh.js'

export function collectionStyle(seed?: number) {
  return seed === undefined ? 0 : (1 + Math.floor(Math.abs(seed))) % 3
}

type Canvas = CanvasRenderingContext2D
type Point = [number, number]

function patch(c: Canvas, ink: string, points: Point[]) {
  c.fillStyle = ink
  c.beginPath()
  c.moveTo(...points[0])
  for (let i = 1; i < points.length; i++) c.lineTo(...points[i])
  c.closePath()
  c.fill()
}

/** Mountain study. The same colour planes become lighter with distance.
 * Short pigment marks follow the slope of each ridge and the lake's horizon. */
export function landscape(c: Canvas, w: number, h: number, id: string, seed: number) {
  const r = seedFor('gouache/' + id, seed)
  const sunX = w * (0.53 + r() * 0.19),
    sunY = h * (0.22 + r() * 0.09)
  const sky = c.createLinearGradient(0, 0, 0, h * 0.72)
  sky.addColorStop(0, '#e5cda9')
  sky.addColorStop(0.85, '#f1bc72')
  sky.addColorStop(1, '#da9a5c')
  c.fillStyle = sky
  c.fillRect(0, 0, w, h)
  for (let i = 0; i < 38; i++) {
    c.fillStyle = i % 2 ? '#fff5cd64' : '#c498725b'
    c.fillRect(w * (r() * 1.23 - 0.13), h * (0.05 + r() * 0.38), 18 + r() * 187, 1 + r() * 6)
  }
  c.fillStyle = '#cc5628'
  c.beginPath()
  c.arc(sunX, sunY, h * (0.121 + r() * 0.045), 0, tau)
  c.fill()
  const coast = h * (0.655 + r() * 0.068)
  function ridge(y: number, slope: number, amplitude: number, ink: string, paint: string) {
    const phase = r() * 7
    const line = (u: number) =>
      h *
      (y +
        slope * (0.5 - u) +
        amplitude *
          (0.62 * Math.sin(7 * u + phase) +
            0.29 * Math.sin(16 * u + phase) +
            0.11 * Math.sin(38 * u + phase)))
    const points: Point[] = [[0, coast]]
    for (let i = 0; i <= 120; i++) points.push([(i * w) / 120, line(i / 120) + (r() - 0.5) * 8])
    points.push([w, coast])
    patch(c, ink, points)
    c.save()
    c.clip()
    c.fillStyle = paint
    for (let i = 0; i < 380; i++) {
      const x = r(),
        y = line(x) + r() * h * 0.155
      c.fillRect(w * x, y, 4 + r() * 17, 3 + r() * 8)
    }
    c.restore()
  }
  ridge(0.413, 0.173, 0.147, '#bc805d', '#f7bc7549')
  ridge(0.501, -0.198, 0.161, '#6f8883', '#19395124')
  ridge(0.589, 0.204, 0.137, '#405f5d', '#c0995c2c')
  ridge(0.713, -0.487, 0.052, '#203d40', '#44684439')
  c.fillStyle = '#537a77'
  c.fillRect(0, coast, w, h - coast)
  for (let i = 0; i < 410; i++) {
    const u = r(),
      y = coast + r() * (h - coast)
    c.fillStyle = i % 2 ? '#395d6782' : '#ecd59d65'
    c.fillRect(u * w, y, r() * 68 + 4, r() * 4 + 1)
  }
  for (let i = 0; i < 38; i++) {
    const t = i / 38,
      length = w * (0.11 + r() * 0.25) * (1 - t * 0.58)
    c.fillStyle = i % 3 ? '#e9b875' : '#f0d7a4'
    c.fillRect(sunX - length * 0.5 + (r() - 0.5) * w * 0.15, coast + t * (h - coast), length, r() * 7)
  }
  patch(c, '#8e4a2b', [
    [0, h * 0.618],
    [w * 0.212, h * 0.682],
    [w * 0.486, h * 0.84],
    [w * 0.301, h * 0.896],
    [0, h * 0.89],
  ])
  patch(c, '#1b3939', [
    [w * 0.72, h],
    [w * 0.815, h * 0.817],
    [w, h * 0.736],
    [w, h],
  ])
  patch(c, '#232e2e', [
    [0, h * 0.766],
    [w * 0.23, h * 0.864],
    [w * 0.566, h],
    [0, h],
  ])
  for (const [u, level, size] of [
    [0.101, 0.857, 0.588],
    [0.171, 0.811, 0.382],
    [0.235, 0.843, 0.459],
    [0.866, 0.919, 0.268],
    [0.932, 0.962, 0.472],
  ]) {
    const x = u * w,
      y = level * h,
      d = (size + r() * 0.037) * h
    c.fillStyle = '#332526'
    c.fillRect(x - 2, y - d, 5, d)
    for (let j = 0; j < 69; j++) {
      const t = r(),
        a = d * (r() - 0.5) * Math.sin(t * Math.PI) * 0.136
      c.fillStyle = j % 4 ? '#172d2c' : '#284137'
      c.beginPath()
      c.ellipse(
        x + a,
        y - d * (1 - 0.83 * t),
        d * (0.008 + r() * 0.031),
        d * (0.043 + r() * 0.115),
        0.24 * Math.sin(j),
        0,
        tau,
      )
      c.fill()
    }
  }
}

export function printStudy(c: Canvas, w: number, h: number, id: string, seed: number) {
  const rand = seedFor('arch/' + id, seed)
  const left = 0.173 + rand() * 0.215
  c.fillStyle = '#e7d3af'
  c.fillRect(0, 0, w, h)
  c.beginPath()
  c.fillStyle = '#2e596a'
  c.arc(w * left, h * 0.71, h * 0.496, Math.PI, 0)
  c.lineTo(w * left + h * 0.496, h)
  c.lineTo(w * left - h * 0.496, h)
  c.fill()
  c.fillStyle = '#b24d2c'
  c.beginPath()
  c.arc(w * 0.792, h * 0.229, h * 0.129, 0, tau)
  c.fill()
  for (let i = 0; i < 12; i++) {
    c.beginPath()
    c.strokeStyle = i % 3 ? '#272f36' : '#956944'
    c.lineWidth = 4
    c.arc(w * 0.634, h * 0.892, h * (0.281 + i * 0.021), Math.PI, 0)
    c.stroke()
  }
  patch(c, '#ce9347', [
    [0, h * 0.81],
    [w * 0.632, h * 0.623],
    [w * 0.795, h],
    [0, h],
  ])
}

export function woven(c: Canvas, w: number, h: number, style: number, id: string, seed: number) {
  const rand = seedFor('weft/' + id, seed)
  if (style === 1) {
    c.fillStyle = '#e6d6b7'
    c.fillRect(0, 0, w, h)
    const cell = Math.min(w, h) / 6
    for (let row = 0; row < 6; row++)
      for (let col = 0; col * cell < w; col++) {
        c.beginPath()
        c.lineWidth = cell * 0.141
        c.strokeStyle = ['#b99364', '#627e78', '#a65838', '#334452'][Math.floor(rand() * 4)]
        c.arc(
          col * cell + cell / 2,
          row * cell + cell / 2,
          cell * 0.405,
          0,
          rand() > 0.42 ? Math.PI * 2 : Math.PI,
        )
        c.stroke()
      }
    return
  }
  // Flat-weave kilim. The units are physical, with stepped edges from
  // a discrete warp grid and a repeated pair of contrasting hooked borders.
  const cream = '#e0c397',
    ochre = '#b88949',
    brick = '#933e27',
    indigo = '#283f40',
    wheat = '#ceab77'
  c.fillStyle = indigo
  c.fillRect(0, 0, w, h)
  const frame = Math.min(62, w * 0.118, h * 0.16)
  c.fillStyle = cream
  c.fillRect(frame, frame, w - 2 * frame, h - 2 * frame)
  function diamond(x: number, y: number, rx: number, ry: number, tint: string, n = 6) {
    c.fillStyle = tint
    for (let j = 0; j < n; j++) {
      const half = (rx * (n - j)) / n
      const step = ry / n
      c.fillRect(x - half, y + j * step, half * 2, step + 0.9)
      c.fillRect(x - half, y - (j + 1) * step, half * 2, step + 0.9)
    }
  }
  const span = w - frame * 2,
    run = h - frame * 2
  const repeat = Math.max(2, Math.round((span / run) * 1.35)),
    unit = span / repeat
  for (let i = 0; i < repeat; i++) {
    const x = frame + (i + 0.5) * unit,
      y = h * 0.5
    diamond(x, y, unit * 0.467, run * 0.452, i % 2 ? indigo : brick, 13)
    diamond(x, y, unit * 0.337, run * 0.344, wheat, 11)
    diamond(x, y, unit * 0.261, run * 0.254, i % 2 ? brick : indigo, 9)
    diamond(x, y, unit * 0.16, run * 0.148, cream, 6)
    diamond(x, y, unit * 0.089, run * 0.091, ochre, 4)
    for (const s of [-1, 1])
      for (const q of [-1, 1]) {
        const u = x + s * unit * 0.371,
          v = y + q * run * 0.344
        diamond(u, v, 0.087 * unit, 0.091 * run, i % 2 ? brick : indigo, 4)
        diamond(u, v, 0.041 * unit, 0.043 * run, ochre, 3)
      }
  }
  for (const [t, col] of [
    [0.127, cream],
    [0.183, ochre],
    [0.821, ochre],
    [0.926, brick],
    [1.098, indigo],
  ] as const) {
    const margin = frame * t
    c.lineWidth = t === 0.926 ? 6 : 2
    c.strokeStyle = col
    c.strokeRect(margin, margin, w - margin * 2, h - margin * 2)
  }
  for (let side = 0; side < 4; side++) {
    c.save()
    c.translate(side === 1 || side === 2 ? w : 0, side > 1 ? h : 0)
    c.rotate(side * Math.PI * 0.5)
    const length = side % 2 ? h : w
    const n = Math.max(1, Math.floor((length - frame) / 44)),
      cell = (length - frame) / n
    for (let i = 0; i < n; i++) {
      const u = frame * 0.5 + cell * i
      diamond(u, frame * 0.5, cell * 0.442, frame * 0.237, i % 3 ? cream : ochre, 4)
      diamond(u, frame * 0.5, cell * 0.19, frame * 0.128, i % 2 ? indigo : brick, 3)
    }
    c.restore()
  }
  for (let i = 0; i < 2800; i++) {
    c.fillStyle = i % 2 ? '#ffe19f26' : '#1d25231f'
    c.fillRect(rand() * w, rand() * h, 3 + rand() * 19, 1 + rand() * 3)
  }
}
