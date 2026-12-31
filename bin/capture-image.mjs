// Local browser input. Reject expensive dimensions before allocating the canvas.
// The original is never inserted as markup or serialized alongside a captured plan.
function dimensions(w, h) {
  if (![w, h].every((n) => Number.isFinite(n) && n >= 16 && n <= 16384) || w * h > 32000000)
    throw Error('Размер изображения должен быть от 16 пикселей до 16 384 по каждой стороне и до 32 Мп.')
}

function jpeg(data) {
  let i = 2
  while (i + 9 < data.length && data[i] === 255) {
    while (data[i] === 255) i++
    const marker = data[i++]
    if (marker === 0xda || marker === 0xd9) break
    if (marker === 1 || (marker >= 0xd0 && marker <= 0xd8)) continue
    const n = data[i] * 256 + data[i + 1]
    if (n < 2 || i + n > data.length) break
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [data[i + 5] * 256 + data[i + 6], data[i + 3] * 256 + data[i + 4]]
    i += n
  }
  throw Error('Не удалось прочитать размеры JPEG.')
}

// Restrict SVG input to self-contained, simple vector line drawings. Filter
// unsupported effects and references even when they only target document IDs.
function vector(bytes) {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const reject = () => {
    throw Error('Для сложного SVG сохраните схему в PNG. Внешние ссылки недоступны.')
  }
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|<\s*(?:script|use|image|foreignObject|style)\b/i.test(text))
    reject()
  const xml = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = xml.documentElement
  if (root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') reject()
  const elements = xml.querySelectorAll('*')
  if (elements.length > 10000) reject()
  const allowed = new Set(
    'svg title desc g rect path circle ellipse line polyline polygon text tspan'.split(' '),
  )
  for (const node of elements) {
    if (!allowed.has(node.localName) || node.namespaceURI !== root.namespaceURI) reject()
    for (const attr of node.attributes) {
      if (/^(on|href|src|style|base)/i.test(attr.localName) || /url\s*\(|@import|\\|\/\*/i.test(attr.value))
        reject()
    }
  }
  const box = root
    .getAttribute('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number)
  const read = (name, n) => {
    const value = root.getAttribute(name)
    return value == null || value.endsWith('%') ? box?.[n] : Number(value.replace(/px$/, ''))
  }
  const w = read('width', 2),
    h = read('height', 3)
  dimensions(w, h)
  root.setAttribute('width', String(w))
  root.setAttribute('height', String(h))
  return new Blob([new XMLSerializer().serializeToString(root)], { type: 'image/svg+xml' })
}

export function sniff(data) {
  if (data.length < 24) throw Error('Файл слишком короткий.')
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (
    view.getUint32(0) === 0x89504e47 &&
    view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(12) === 0x49484452
  ) {
    dimensions(view.getUint32(16), view.getUint32(20))
    return 'image/png'
  }
  if (view.getUint16(0) === 0xffd8) {
    dimensions(...jpeg(data))
    return 'image/jpeg'
  }
  if (data.length >= 30 && view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57454250) {
    switch (view.getUint32(12)) {
      case 0x56503858:
        if (data[20] & 2) throw Error('Сохраните один кадр WebP без анимации.')
        dimensions(1 + (view.getUint32(24, true) & 0xffffff), 1 + (view.getUint32(26, true) >>> 8))
        break
      case 0x5650384c: {
        const bits = view.getUint32(21, true)
        dimensions(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff))
        break
      }
      case 0x56503820:
        dimensions(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
        break
      default:
        throw Error('Неизвестный вариант WebP.')
    }
    return 'image/webp'
  }
  if (new TextDecoder().decode(data.subarray(0, 512)).trimStart().startsWith('<')) return 'image/svg+xml'
  throw Error('Выберите PNG, JPEG, WebP или простой SVG.')
}

export async function sheet(file) {
  if (!file?.size || file.size > 16 * 1024 * 1024) throw Error('Выберите непустое изображение до 16 МБ.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniff(bytes)
  if (type === 'image/svg+xml' && bytes.length > 2 * 1024 * 1024) throw Error('Размер SVG ограничен 2 МБ.')
  const blob = type === 'image/svg+xml' ? vector(bytes) : new Blob([bytes], { type })
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    try {
      await img.decode()
    } catch {
      throw Error('Не удалось открыть этот снимок. Попробуйте PNG.')
    }
    const w = img.naturalWidth,
      h = img.naturalHeight
    dimensions(w, h)
    const k = Math.min(1, 2048 / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * k)
    canvas.height = Math.round(h * k)
    const c = canvas.getContext('2d', { willReadFrequently: true })
    c.fillStyle = '#fff'
    c.fillRect(0, 0, canvas.width, canvas.height)
    c.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function pixels(source, threshold = 128) {
  const { width, height } = source
  const p = source.getContext('2d').getImageData(0, 0, width, height).data
  const ink = new Uint8Array(width * height)
  for (let i = 0; i < ink.length; i++)
    ink[i] = Number((p[i * 4] * 3 + p[i * 4 + 1] * 6 + p[i * 4 + 2]) / 10 < threshold)
  return { ink, width, height }
}
