import * as T from 'three'
import { seedFor, tau } from './collection-mesh.js'

// One sheet of translucent inks. Keep gutters for bilinear filtering and a
// clear texel at (0, 0) for unprinted parts of the same merged geometry.
const size = 1024
const tiles = {
  cover: [8, 8, 448, 544],
  spine: [472, 8, 76, 544],
  lens: [564, 8, 300, 300],
  shutter: [880, 8, 132, 132],
  aperture: [880, 156, 132, 132],
  leaves: [564, 324, 218, 110],
  plate: [798, 324, 214, 110],
  scale: [564, 450, 448, 46],
  knurl: [564, 512, 448, 40],
  glaze: [8, 568, 620, 180],
  leather: [644, 568, 368, 180],
  label: [8, 764, 652, 252],
  seal: [676, 764, 180, 180],
  play: [872, 764, 62, 62],
  menu: [950, 764, 62, 62],
  select: [872, 842, 140, 140],
} as const
export type Print = keyof typeof tiles | 'handle'
const bowlRows = [180, 176, 162, 46, 42, 38, 35, 3, 0]

// Preserve face seams before batching. Cylinder sides and caps have their own
// vertices. The nested lens caps share a projection, down the -Z axis.
export function imprint(geometry: T.BufferGeometry, name: Print, radius = 1) {
  const { position, normal, uv } = geometry.attributes
  const [x, y, w, h] = tiles[name === 'handle' ? 'glaze' : name]
  for (let i = 0; i < uv.count; i++) {
    let u = uv.getX(i),
      v = 1 - uv.getY(i),
      visible = true
    if (geometry instanceof T.BoxGeometry) {
      // RoundedBoxGeometry keeps the six contiguous patches of BoxGeometry.
      const face = Math.floor((6 * i) / uv.count)
      if (name === 'cover') visible = face === 2
      if (name === 'spine') {
        visible = face === 1
        u = v
        v = 1 - uv.getX(i)
      }
      if (name === 'plate') visible = face === 5
      if (name === 'leaves') visible = face !== 2 && face !== 3
    } else if (geometry instanceof T.CylinderGeometry) {
      const cap = normal.getY(i)
      if (name === 'lens') {
        visible = cap < -0.5
        u = 0.5 - position.getX(i) / (2 * radius)
        v = 0.5 + position.getZ(i) / (2 * radius)
        // Slight convexity under the anti-reflective coating moves the
        // reflected highlight with the observer, without moving the collider.
        if (visible && Math.hypot(u - 0.5, v - 0.5) <= 0.35) {
          const nx = (0.5 - u) * 0.56,
            nz = (v - 0.5) * 0.56
          normal.setXYZ(i, nx, -Math.sqrt(1 - nx * nx - nz * nz), nz)
        }
      } else if (name === 'label' || name === 'knurl' || name === 'scale') {
        visible = Math.abs(cap) < 0.5
      } else {
        visible = cap > 0.5
        u = uv.getY(i)
        v = uv.getX(i)
      }
    } else if (name === 'glaze') {
      // Lathe UVs use cross-section indices, not height. Unroll the outside,
      // rolled lip and the return to the bottom of the cup separately.
      v = bowlRows[i % bowlRows.length] / h
    } else if (name === 'handle') {
      u = 0.14 + u * 0.25
      v = 0.35 + v * 0.35
    }
    if (visible) uv.setXY(i, (x + 0.5 + u * (w - 1)) / size, 1 - (y + 0.5 + v * (h - 1)) / size)
    else uv.setXY(i, 0, 0)
  }
}

const foil = '#e9b766',
  ivory = '#fff0cc',
  rust = '#ad4527',
  pine = '#173c3b'

/** Allocated once by buildScene and released with the materials in that scene. */
export function propAtlas() {
  if (typeof document === 'undefined') return
  const sheet = document.createElement('canvas')
  sheet.width = sheet.height = size
  const c = sheet.getContext('2d')
  if (!c) return
  const random = seedFor('portable')
  const panel = (name: keyof typeof tiles, draw: (w: number, h: number) => void) => {
    const [x, y, w, h] = tiles[name]
    c.save()
    c.translate(x, y)
    c.beginPath()
    c.rect(0, 0, w, h)
    c.clip()
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    draw(w, h)
    c.restore()
  }
  const rect = (x: number, y: number, w: number, h: number, ink: string) => {
    c.fillStyle = ink
    c.fillRect(x, y, w, h)
  }
  const dot = (x: number, y: number, r: number, ink: string | CanvasGradient, line = 0) => {
    c.beginPath()
    c.arc(x, y, r, 0, tau)
    if (line) {
      c.lineWidth = line
      c.strokeStyle = ink
      c.stroke()
    } else {
      c.fillStyle = ink
      c.fill()
    }
  }
  const text = (value: string, x: number, y: number, font: string, ink: string, width: number) => {
    c.fillStyle = ink
    c.font = font
    c.fillText(value, x, y, width)
  }
  const ticks = (n: number, radius: number, length: number, color: string) => {
    c.save()
    for (let i = 0; i < n; i++) {
      rect(-0.7, -radius, 1.4, i % 5 === 0 ? length : length * 0.4, color)
      c.rotate(tau / n)
    }
    c.restore()
  }
  const weave = (w: number, h: number) => {
    for (let x = 1; x < w; x += 3) rect(x, 0, 1, h, '#150f1333')
    for (let y = 0; y < h; y += 3) rect(0, y, w, 1, '#ffdfac0a')
  }
  panel('cover', (w, h) => {
    weave(w, h)
    rect(28, 0, 10, h, '#190d0c3b')
    rect(43, 0, 2, h, '#ffe4be44')
    c.strokeStyle = '#d6a461cb'
    c.lineWidth = 1.5
    c.strokeRect(51, 35, 355, h - 70)
    text('Э Т Ю Д Ы    •    I', 224, 55, 'bold 15px serif', foil, 180)
    text('О СВЕТЕ', 224, 115, 'bold 59px Georgia, serif', ivory, 315)
    text('Ф О Т О Г Р А Ф И Я', 224, 459, 'bold 20px serif', ivory, 315)
    text('М М X X', 224, 489, '15px serif', foil, 180)
    c.translate(w / 2, h / 2)
    ticks(80, 110, 15, foil)
    dot(0, 0, 91, foil, 1.4)
    dot(0, 0, 23, rust)
    dot(0, 0, 19, foil)
    dot(-5, -4, 12, ivory)
    for (let i = 0; i < 8; i++) {
      dot(0, -117, i % 2 ? 2 : 4, ivory)
      c.rotate(tau / 8)
    }
  })
  panel('spine', (w, h) => {
    weave(w, h)
    c.translate(w / 2, h / 2)
    c.rotate(-tau / 4)
    for (const x of [-232, -222, 222, 232]) rect(x, -w / 2, 3, w, foil)
    text('О СВЕТЕ', 0, 0, 'bold 40px Georgia, serif', ivory, 250)
    for (const x of [-175, 175]) {
      dot(x, 0, 17, foil, 1.5)
      dot(x, 0, 8, foil)
    }
  })
  panel('leaves', (w, h) => {
    for (let i = 0; i < h; i++) {
      c.globalAlpha = 0.05 + random() * 0.32
      rect(0, i, w, 1, i % 2 ? '#52280d' : '#fff9dc')
    }
    c.globalAlpha = 0.5
    for (const y of [0, h - 5]) rect(0, y, w, 5, '#855c39')
  })
  panel('glaze', (w, h) => {
    // Pooling around the lip, pale interior and an uneven dip line above
    // the unglazed clay foot. Periodic waves close at the lathe seam.
    rect(0, 0, w, 43, '#f2dfbd')
    rect(0, 28, w, 1, '#98461735')
    rect(0, 39, w, 5, '#ffe9bb')
    for (let x = 0; x < w; x++) {
      const a = (x / w) * tau
      const y = 136 + 2 * Math.sin(4 * a) + 1.6 * Math.sin(9 * a) + Math.sin(21 * a)
      rect(x, y - 3, 1, 5, '#632411a6')
      rect(x, y, 1, h - y, '#dbad76')
      rect(x, y + 3, 1, 1, '#fff0be')
    }
    for (let i = 0; i < 1650; i++) {
      const x = random() * w,
        y = random() * h,
        r = 0.33 + random() ** 5 * 1.5
      if (y < 43) dot(x, y, 0.5, '#8b452634')
      else dot(x, y, r, i % 4 ? '#39140783' : '#ffe4ab82')
    }
  })
  panel('leather', (w, h) => {
    for (let y = 0; y < h; y += 5)
      for (let x = 0; x < w; x += 5) {
        const a = x + random() * 3,
          b = y + random() * 3
        dot(a, b + 1, 2.2, '#0000009c')
        dot(a, b, 1.6, '#d6cab717')
      }
  })
  panel('plate', (w, h) => {
    text('S   –   3 5', w / 2, h * 0.23, 'bold 20px sans-serif', ivory, 130)
  })
  panel('knurl', (w, h) => {
    for (let i = 0; i < 64; i++) {
      rect(i * 7, 0, 3, h, '#000000d6')
      rect(i * 7 + 3, 0, 1, h, '#fff8d77d')
    }
    for (const y of [0, h - 4]) rect(0, y, w, 4, '#00000080')
  })
  panel('scale', (w, h) => {
    for (let i = 0; i < 40; i++) rect((i * w) / 40, 0, 1.7, i % 4 ? 6 : 12, ivory)
    text('M    0.5    0.7    1    1.5    2    3    5    10    ∞', w / 2, 29, 'bold 20px sans-serif', ivory, w - 12)
    rect(w / 2 - 2, 0, 4, 14, '#f34217')
  })
  for (const dial of ['shutter', 'aperture'] as const) {
    panel(dial, (w, h) => {
      c.translate(w / 2, h / 2)
      const values =
        dial === 'shutter'
          ? ['A', '30', '60', '125', '250', '500', '1K', 'B']
          : ['P', '2', '2.8', '4', '5.6', '8', '11', '16']
      for (const value of values) {
        text(value, 0, -48, 'bold 17px sans-serif', value === values[0] ? '#ff5522' : ivory, 32)
        c.rotate(tau / values.length)
      }
      dot(0, 0, 29, '#968c7e', 1.5)
      ticks(16, 25, 4, '#968c7e')
    })
  }
  panel('play', () => {
    c.beginPath()
    c.moveTo(20, 13)
    c.lineTo(48, 31)
    c.lineTo(20, 49)
    c.fillStyle = ivory
    c.fill()
  })
  panel('menu', () => {
    for (const y of [17, 28, 39]) rect(14, y, 34, 5, ivory)
  })
  panel('select', (w, h) => {
    text('OK', w / 2, h / 2, 'bold 58px sans-serif', ivory, 100)
  })
  panel('lens', (w, h) => {
    c.translate(w / 2, h / 2)
    dot(0, 0, 150, '#1b1a1b')
    for (const r of [148, 143, 115, 111]) dot(0, 0, r, '#74716c', 1.6)
    const letters = 'ASPHERICAL    •    50 mm    1 : 1.8    •    Ø 49    '
    for (const char of letters) {
      text(char, 0, -129, 'bold 17px sans-serif', '#f7ecdb', 16)
      c.rotate(tau / letters.length)
    }
    const optic = c.createRadialGradient(0, 0, 0, 0, 0, 109)
    for (const [stop, ink] of [
      [0, '#050912'], [0.41, '#071827'], [0.57, '#3e3570'], [0.7, '#13283b'],
      [0.84, '#247788'], [0.95, '#092435'], [1, '#060b15'],
    ] as const) optic.addColorStop(stop, ink)
    dot(0, 0, 109, optic)
    for (const r of [53, 78, 82, 101]) dot(0, 0, r, '#9297da83', 1.5)
    for (let i = 0; i < 8; i++) {
      c.beginPath()
      c.moveTo(-14, -34)
      c.lineTo(14, -34)
      c.lineTo(53, 0)
      c.fillStyle = '#172d38'
      c.fill()
      c.rotate(tau / 8)
    }
    c.beginPath()
    c.arc(0, 0, 87, 3.5, 4.65)
    c.strokeStyle = '#95edffc7'
    c.lineWidth = 7
    c.stroke()
    dot(-38, -46, 16, '#92b4ef86')
    dot(-34, -42, 8, '#d5feff')
    dot(27, 21, 4, '#aaffdc')
    dot(43, 52, 12, '#a07cff84')
  })
  panel('label', (w, h) => {
    rect(0, 0, w, h, '#f0dfbc')
    for (let i = 0; i < 34; i++) {
      c.beginPath()
      for (let x = 0; x <= w; x += 4) {
        const a = (tau * x) / w
        c.lineTo(x, 70 + 3.6 * i + 19 * Math.sin(a * 4 + i * 0.072) + 9 * Math.sin(a * 9))
      }
      c.lineWidth = 1.4
      c.strokeStyle = '#54766a'
      c.stroke()
    }
    for (const x of [w / 4, (w * 3) / 4]) {
      dot(x, 108, 88, '#f0dfbc')
      dot(x, 108, 82, pine, 2)
      dot(x, 108, 76, rust, 1)
      if (x < w / 2) {
        text('П И Т Ь Е В А Я', x, 68, 'bold 15px serif', rust, 118)
        text('ВОДА', x, 110, 'bold 43px Georgia, serif', pine, 140)
        text('П Р И Р О Д Н А Я', x, 151, 'bold 13px serif', pine, 118)
      } else {
        // The metal medallion is centred at y=96 on the +Z side.
        dot(x, 96, 49, rust, 2)
        text('В О Д А', x, 161, 'bold 21px Georgia, serif', pine, 92)
      }
    }
    for (const y of [9, 184, 231, 240]) rect(0, y, w, 2, rust)
    for (let i = 0; i < 2500; i++) rect(random() * w, random() * h, 1, 1, '#64351b40')
  })
  panel('seal', (w, h) => {
    c.translate(w / 2, h / 2)
    dot(0, 0, 85, pine)
    ticks(48, 81, 13, foil)
    dot(0, 0, 62, ivory, 3)
    dot(0, -16, 24, foil)
    for (const y of [21, 33, 45]) rect(y - 60, y, 120 - 2 * y, 5, ivory)
  })
  const atlas = new T.CanvasTexture(sheet)
  atlas.name = 'loft5/portable'
  atlas.colorSpace = T.SRGBColorSpace
  atlas.anisotropy = 4
  return atlas
}
