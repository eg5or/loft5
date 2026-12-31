import { readFile, stat, mkdtemp, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { extname, resolve, join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { chromium } from 'playwright'
import { round } from './capture-plan.mjs'

const run = promisify(execFile)
const formats = {
  '.svg': 'image/svg+xml',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
}
export const isVideo = (file) => /\.(mp4|mov|m4v|webm|mkv)$/i.test(file)
export async function bounded(file, mb = 16) {
  const s = await stat(file)
  if (!s.isFile() || s.size > mb * 1024 * 1024)
    throw Error('Expected regular input files up to ' + mb + ' MB each')
}
export async function sourceImage(file, page = 1) {
  const ext = extname(file).toLowerCase()
  await bounded(file, ext === '.pdf' ? 100 : 32)
  if (ext === '.pdf') {
    if (!Number.isInteger(page) || page < 1 || page > 5000) throw Error('page must be a positive integer')
    const args = [
      '-f',
      String(page),
      '-l',
      String(page),
      '-singlefile',
      '-scale-to',
      '1800',
      '-png',
      resolve(file),
    ]
    try {
      const { stdout } = await run('pdftoppm', args, {
        encoding: 'buffer',
        timeout: 30000,
        maxBuffer: 32 * 1024 * 1024,
      })
      return { mime: 'image/png', bytes: stdout }
    } catch (e) {
      throw Error(
        e.code === 'ENOENT'
          ? 'PDF support requires Poppler pdftoppm on PATH'
          : 'Unable to rasterize that PDF page',
      )
    }
  }
  if (!Object.hasOwn(formats, ext)) throw Error('Use PNG, JPEG, WebP, AVIF, SVG or PDF')
  const bytes = await readFile(file)
  if (
    ext === '.svg' &&
    /<!DOCTYPE|<!ENTITY|<\s*(script|foreignObject|animate|set)\b|\bon\w+\s*=|@import|(?:href|src)\s*=\s*['"]\s*(?!#)/i.test(
      bytes.toString(),
    )
  )
    throw Error('Use plain SVG paths and outlines without active or external content')
  return { mime: formats[ext], bytes }
}

export async function videoFrames(file, consume) {
  await bounded(file, 2048)
  const dir = await mkdtemp(join(tmpdir(), 'loft5-frames-'))
  try {
    // Restrict input to local camera/movie containers. No playlists or external protocols.
    const formats = extname(file)
      .toLowerCase()
      .match(/webm|mkv/)
      ? 'matroska'
      : 'mov'
    const args = [
      '-nostdin',
      '-v',
      'error',
      '-threads',
      '2',
      '-f',
      formats,
      '-protocol_whitelist',
      'file',
      '-i',
      resolve(file),
      '-map',
      '0:v:0',
      '-an',
      '-sn',
      '-dn',
      '-map_metadata',
      '-1',
      '-vf',
      'fps=1:start_time=0:round=up,scale=w=960:h=960:force_original_aspect_ratio=decrease',
      '-frames:v',
      '180',
      '-q:v',
      '3',
      join(dir, 'frame-%03d.jpg'),
    ]
    try {
      await run('ffmpeg', args, { timeout: 90000, maxBuffer: 1024 * 1024 })
    } catch (e) {
      throw Error(
        e.code === 'ENOENT'
          ? 'Video support requires ffmpeg on PATH'
          : 'Unable to decode video. Use a short local MOV, MP4, MKV or WebM',
      )
    }
    const names = (await readdir(dir)).filter((n) => /^frame-\d+\.jpg$/.test(n)).sort()
    if (!names.length) throw Error('No video frames decoded')
    for (const [second, name] of names.entries())
      if ((await consume({ bytes: await readFile(join(dir, name)), mime: 'image/jpeg' }, second)) === false)
        break
    return names.length
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

export async function withPixels(fn) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true })
    await page.route('**/*', (r) => r.abort())
    await page.setContent(
      '<meta http-equiv="Content-Security-Policy" content="default-src \u0027none\u0027; img-src data:">',
    )
    return await fn(async ({ mime, bytes }, mode = 'photo', threshold = 128) => {
      if (!Number.isFinite(threshold) || threshold < 0 || threshold > 255)
        throw Error('Ink threshold must be between 0 and 255')
      const result = await page.evaluate(
        async ({ url, mode, threshold }) => {
          const img = new Image()
          img.src = url
          await img.decode()
          if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth * img.naturalHeight > 80000000)
            throw Error('Image dimensions outside the supported range')
          const limit = mode === 'plan' ? 2048 : mode === 'compare' ? 1024 : 480
          const scale = Math.min(1, limit / Math.max(img.naturalWidth, img.naturalHeight))
          const canvas = document.createElement('canvas'),
            ctx = canvas.getContext('2d', { willReadFrequently: true })
          const width = (canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))),
            height = (canvas.height = Math.max(1, Math.round(img.naturalHeight * scale)))
          ctx.fillStyle = 'white'
          ctx.fillRect(0, 0, width, height)
          ctx.drawImage(img, 0, 0, width, height)
          const preview = canvas.toDataURL(mode === 'plan' ? 'image/png' : 'image/jpeg', 0.9)
          const encode = (data) => {
            let chunks = ''
            for (let i = 0; i < data.length; i += 16384)
              chunks += String.fromCharCode(...data.subarray(i, i + 16384))
            return btoa(chunks)
          }
          if (mode === 'plan') {
            const p = ctx.getImageData(0, 0, width, height).data
            const ink = new Uint8Array(width * height)
            for (let i = 0; i < ink.length; i++)
              ink[i] = +((p[i * 4] * 3 + p[i * 4 + 1] * 6 + p[i * 4 + 2]) / 10 < threshold)
            return { preview, width, height, ink: encode(ink) }
          }
          canvas.width = 96
          canvas.height = 64
          ctx.drawImage(img, 0, 0, 96, 64)
          return { preview, width, height, rgba: encode(ctx.getImageData(0, 0, 96, 64).data) }
        },
        { url: 'data:' + mime + ';base64,' + bytes.toString('base64'), mode, threshold },
      )
      for (const k of ['rgba', 'ink']) if (result[k]) result[k] = Buffer.from(result[k], 'base64')
      return result
    })
  } finally {
    await browser.close()
  }
}

// A coarse spatial histogram and local gradient map make matches debuggable
// without keeping raw photos, EXIF, filenames or identifying embeddings in plans.
const w = 96,
  h = 64
const grey = (buf, i) => buf[i] * 0.26 + buf[i + 1] * 0.65 + buf[i + 2] * 0.09
const luma = (buf, x, y) => grey(buf, (x + y * w) * 4)
function edges(buf, x, y) {
  const dx = luma(buf, Math.min(w - 1, x + 1), y) - luma(buf, Math.max(0, x - 1), y)
  const dy = luma(buf, x, Math.min(h - 1, y + 1)) - luma(buf, x, Math.max(0, y - 1))
  return Math.hypot(dx, dy)
}
function averages(buf, x0, y0, dx, dy) {
  const c = [0, 0, 0, 0, 0]
  for (let y = y0; y < y0 + dy; y++)
    for (let x = x0; x < x0 + dx; x++) {
      const off = (x + y * w) * 4
      for (let i = 0; i < 3; i++) c[i] += buf[off + i]
      c[3] += edges(buf, x, y)
      c[4] += +(luma(buf, x, y) > 230)
    }
  return c.map((v) => v / (dx * dy))
}
const hex = (values) =>
  '#' +
  values
    .slice(0, 3)
    .map((v) => Math.round(v).toString(16).padStart(2, '0'))
    .join('')
export function describe(rgba) {
  const signature = []
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 12; x++) {
      const box = averages(rgba, x * 8, y * 8, 8, 8)
      signature.push(...box.slice(0, 4))
    }
  const c = averages(rgba, 0, 0, w, h),
    base = averages(rgba, 7, 48, 82, 16)
  const wall = averages(rgba, 20, 7, 56, 17)
  const light = grey(c, 0)
  const floorType =
    base[0] > base[2] * 1.3 && base[1] > base[2] * 1.05 ? 'wood' : base[3] > 28 ? 'tile' : 'concrete'
  return {
    signature,
    swatches: { wall: hex(wall), floor: hex(base), floorType },
    light: {
      value: Math.round(light),
      brightness: light < 75 ? 'dim' : light < 165 ? 'medium' : 'bright',
      tint: c[0] > c[2] + 20 ? 'warm' : c[2] > c[0] + 20 ? 'cool' : 'neutral',
      highlights: round(c[4]),
    },
    contrast: round(c[3]),
  }
}
export function difference(a, b) {
  return round(
    a.signature.reduce((sum, num, i) => sum + Math.abs(num - b.signature[i]), 0) / a.signature.length,
  )
}
export function comparePixels(reference, candidate) {
  const a = describe(reference.rgba),
    b = describe(candidate.rgba)
  let color = 0,
    edge = 0
  const heat = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      let col = 0
      for (let n = 0; n < 3; n++) col += Math.abs(candidate.rgba[i + n] - reference.rgba[i + n]) / 3
      const delta = Math.abs(edges(reference.rgba, x, y) - edges(candidate.rgba, x, y))
      heat.push(Math.min(255, Math.round(col * 0.58 + delta * 0.42)))
      color += col
      edge += delta
    }
  const aspectError = round(Math.abs(reference.width / reference.height - candidate.width / candidate.height))
  return {
    metrics: {
      rgbMAE: round(color / (w * h)),
      gradientMAE: round(edge / (w * h)),
      brightnessShift: b.light.value - a.light.value,
      aspectError,
      reference: a.swatches,
      candidate: b.swatches,
    },
    heat,
  }
}

// Apple Vision works locally on the resampled frames. Explicit opt-in keeps CLI
// output portable by default and avoids transmitting even the raw input path.
export async function vision(frames, mode) {
  if (process.platform !== 'darwin')
    throw Error('--vision requires macOS and Swift. Run without --vision to use the portable analyser.')
  const { fileURLToPath } = await import('node:url')
  const code = fileURLToPath(new URL('./capture-vision.swift', import.meta.url))
  const input = JSON.stringify(frames.map((f) => f.preview.split(',')[1]))
  const task = run('swift', [code, mode], { timeout: 120000, maxBuffer: 2 * 1024 * 1024 })
  task.child.stdin.on('error', () => {})
  task.child.stdin.end(input)
  try {
    const { stdout } = await task
    return JSON.parse(stdout).map((rows) => rows.map((r) => ({ ...r, score: round(r.score) })))
  } catch {
    throw Error('Local macOS Vision unavailable. Install the Swift toolchain or run without --vision.')
  }
}
