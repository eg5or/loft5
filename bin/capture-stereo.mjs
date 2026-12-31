import { round } from './capture-plan.mjs'
import { page } from './capture-review.mjs'

// A small, deterministic stereo bench for rectified, same-intrinsics pairs.
// It never writes a room, a collider, an original photo or an AR mesh.
const width = 96,
  height = 64,
  radius = 2
function luminance({ rgba }) {
  const result = new Float32Array(width * height)
  for (let i = 0; i < result.length; i++)
    result[i] = rgba[4 * i] * 0.25 + rgba[4 * i + 1] * 0.6 + rgba[4 * i + 2] * 0.15
  return result
}
function match(a, b, x, y, sign) {
  let best = Infinity,
    second = Infinity,
    disparity = 0
  const centre = y * width + x
  let low = 255,
    high = 0
  for (let v = -radius; v <= radius; v++)
    for (let u = -radius; u <= radius; u++) {
      const value = a[centre + v * width + u]
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
  if (high - low < 28) return null
  for (let d = 0; d <= 24; d++) {
    if (x + sign * d < radius || x + sign * d >= width - radius) break
    let sad = 0
    for (let v = -radius; v <= radius; v++)
      for (let u = -radius; u <= radius; u++) {
        const k = centre + v * width + u
        sad += Math.abs(a[k] - b[k + sign * d])
      }
    if (sad < best) {
      second = best
      best = sad
      disparity = d
    } else if (sad < second) second = sad
  }
  return !disparity || !Number.isFinite(second) || best > 580 || best > second * 0.78 || second - best < 12
    ? null
    : disparity
}
export function stereo(left, right, baseline, hfov) {
  if (!(
    Number.isFinite(baseline) &&
    baseline > 0.005 &&
    baseline <= 5 &&
    Number.isFinite(hfov) &&
    hfov >= 15 &&
    hfov <= 140
  ))
    throw Error('Use baseline in metres (0.005,5] and horizontal FOV in degrees [15,140]')
  if (Math.abs(left.width / left.height - right.width / right.height) > 0.01)
    throw Error('Rectify and crop stereo images to the same proportions')
  const a = luminance(left),
    b = luminance(right),
    points = [],
    depth = [],
    disparity = []
  const aspect = left.width / left.height
  const fx = (width * 0.5) / Math.tan((hfov * Math.PI) / 360)
  for (let y = radius; y < height - radius; y++)
    for (let x = radius; x < width - radius; x++) {
      const d = match(a, b, x, y, -1)
      if (d === null || match(b, a, x - d, y, 1) !== d) continue
      const z = (baseline * fx) / d
      depth.push(z)
      disparity.push(d)
      const i = (y * width + x) * 4
      const px = ((x + 0.5 - width / 2) * z) / fx,
        py = ((((height / 2 - y - 0.5) * width) / (height * aspect)) * z) / fx
      points.push([round(px), round(py), round(-z), left.rgba[i], left.rgba[i + 1], left.rgba[i + 2]])
    }
  if (points.length < 24)
    throw Error(
      'Insufficient textured stereo matches. Check left/right order, rectification and measured camera spacing.',
    )
  const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
  return {
    points,
    stats: {
      baseline,
      hfov,
      fx: round(fx),
      aspect: round(aspect),
      width,
      height,
      points: points.length,
      matchedFraction: round(points.length / ((width - 2 * radius) * (height - 2 * radius))),
      medianDisparity: median(disparity),
      medianDepth: round(median(depth)),
      confidence: 'estimated',
    },
  }
}
export function toPLY(points) {
  return [
    'ply',
    'format ascii 1.0',
    'comment camera-local metres, camera looks towards negative Z',
    'element vertex ' + points.length,
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'end_header',
    ...points.map((p) => p.join(' ')),
    '',
  ].join('\n')
}
export function windowBench(image, { points, stats }) {
  return page(
    'Параллакс за окном',
    `<div class="split">
 <section>
 <canvas id="view" aria-label="Предварительный вид за окном"></canvas>
 <label>Сдвиг точки наблюдения<input id="offset" type="range" min="0" max="100" value="0"></label>
 <output id="result"></output>
 </section>
 <aside>
 <label>Способ проекции<select id="layer">
 <option value="hybrid">Панорама и точки глубины</option>
 <option value="splats">Гауссовы пятна</option>
 <option value="cloud">Измеренные точки</option>
 <option value="flat">Плоский фон</option>
 </select></label>
 <p id="count"></p>
 <small>Проверяйте швы, ореолы и пустоты при смещении камеры. Стенд показывает приближение по двум выровненным кадрам. Положение стен и окон сохраняется в исходном плане.</small>
 </aside></div>`,
    function ({ preview, points, stats: s }) {
      const canvas = el('view'),
        ctx = canvas.getContext('2d')
      const tex = document.createElement('canvas'),
        source = new Image()
      const w = 192,
        h = Math.max(16, Math.min(384, Math.round(w / s.aspect)))
      canvas.width = tex.width = w
      canvas.height = tex.height = h
      const base = tex.getContext('2d')
      const pixels = w * h
      function render() {
        const t = +el('offset').value / 100,
          mode = el('layer').value
        if (mode === 'flat') {
          ctx.drawImage(source, 0, 0, w, h)
          el('result').textContent = 'Фон неподвижен'
          return
        }
        const depth = new Float32Array(pixels).fill(Infinity),
          weight = new Float32Array(pixels)
        const rgb = new Float32Array(pixels * 3)
        const sigma = mode === 'cloud' ? 0 : 1.04
        const focal = (w * s.fx) / s.width
        const range = Math.ceil(sigma * 2)
        for (const [x, y, z, r, g, b] of points) {
          const tx = ((x - s.baseline * t) * focal) / -z + w / 2 - 0.5,
            ty = h / 2 - (y * focal) / -z - 0.5
          for (let v = Math.round(ty) - range; v <= Math.round(ty) + range; v++)
            for (let u = Math.round(tx) - range; u <= Math.round(tx) + range; u++) {
              if (u < 0 || u >= w || v < 0 || v >= h) continue
              const i = u + v * w
              if (-z > depth[i] * 1.05) continue
              if (-z < depth[i] * 0.95) {
                depth[i] = -z
                weight[i] = 0
                rgb.fill(0, 3 * i, 3 * i + 3)
              }
              const q = sigma ? Math.exp(-((tx - u) ** 2 + (ty - v) ** 2) / (2 * sigma ** 2)) : 1
              weight[i] += q
              rgb[3 * i] += r * q
              rgb[3 * i + 1] += g * q
              rgb[3 * i + 2] += b * q
            }
        }
        const image = ctx.createImageData(w, h)
        const bg = base.getImageData(0, 0, w, h).data
        let uncovered = 0
        for (let i = 0; i < pixels; i++) {
          if (weight[i] < 0.08) uncovered++
          const a = mode === 'hybrid' ? Math.min(weight[i], 1) : weight[i] > 0 ? 1 : 0
          for (let c = 0; c < 3; c++)
            image.data[4 * i + c] =
              (a * rgb[3 * i + c]) / Math.max(weight[i], 0.001) +
              (1 - a) * (mode === 'hybrid' ? bg[4 * i + c] : 26)
          image.data[4 * i + 3] = 255
        }
        ctx.putImageData(image, 0, 0)
        el('result').textContent =
          'Сдвиг ' +
          Math.round(t * s.baseline * 100) +
          ' см · Без надёжного покрытия ' +
          ((100 * uncovered) / pixels).toFixed(1) +
          '%'
      }
      el('count').textContent = s.points + ' точек · Медианная глубина ' + s.medianDepth + ' м'
      source.onload = () => {
        base.drawImage(source, 0, 0, w, h)
        el('layer').onchange = el('offset').oninput = render
        render()
      }
      source.src = preview
    },
    { preview: image.preview, points, stats },
  )
}
