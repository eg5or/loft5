import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { checked } from './project.mjs'
import { assemble, calibrate, dxf, lidar, traceRaster } from './capture-plan.mjs'
import {
  bounded,
  comparePixels,
  describe,
  difference,
  isVideo,
  sourceImage,
  videoFrames,
  withPixels,
  vision,
} from './capture-media.mjs'
import { comparison, contacts, tracer } from './capture-review.mjs'

const help = {
  trace: 'IMAGE_OR_PDF NEW_DIR [CALIBRATION.json]',
  plan: 'IMAGE_PDF_DXF_OR_ROOMPLAN NEW_DIR [CALIBRATION.json]',
  survey: 'PLAN.json NEW_DIR [--room ID | --auto] PHOTO ... VIDEO ...',
  apply: 'PLAN.json DECISIONS.json NEW_PLAN.json',
  stereo: 'LEFT RIGHT NEW_DIR BASELINE_METRES HORIZONTAL_FOV_DEGREES',
  compare: 'PHOTO RENDER_OR_PLAN NEW_DIR [POSE.json]',
}
const save = (file, data) =>
  writeFile(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n', {
    mode: 0o600,
    flag: 'wx',
  })
async function json(file) {
  await bounded(file)
  return JSON.parse(await readFile(file, 'utf8'))
}
async function folder(dir, files) {
  await mkdir(dir, { mode: 0o700 })
  for (const [name, value] of Object.entries(files)) await save(join(dir, name), value)
}
async function outline(mode, [file, dir, settings], useVision) {
  const config = settings ? await json(settings) : {}
  const fmt = extname(file).toLowerCase()
  let data
  const outputs = {}
  let labels = []
  if (mode === 'plan' && fmt === '.dxf') {
    await bounded(file)
    data = dxf(await readFile(file, 'utf8'), config)
  } else if (mode === 'plan' && fmt === '.json') data = lidar(await json(file), config)
  else {
    const img = await sourceImage(file, config.page)
    const frame = await withPixels((decode) => decode(img, 'plan', config.threshold))
    let trace
    try {
      trace = traceRaster(frame, config)
    } catch (e) {
      if (mode === 'plan') throw e
      trace = { rectangles: [], gaps: [], warnings: [e.message] }
    }
    if (useVision) [labels] = await vision([frame], 'text')
    outputs['trace.html'] = tracer(frame, trace, config, labels)
    if (mode === 'trace') {
      await folder(dir, outputs)
      return {
        size: [frame.width, frame.height],
        rooms: trace.rectangles.length,
        gaps: trace.gaps.length,
        review: join(dir, 'trace.html'),
        labels,
        warnings: trace.warnings ?? [],
      }
    }
    data = calibrate(trace, config)
  }
  const { plan, evidence } = assemble(data, config)
  if (labels.length) evidence.dimensionCandidates = labels
  await folder(dir, { ...outputs, 'plan.json': plan, 'evidence.json': evidence })
  return {
    plan: join(dir, 'plan.json'),
    rooms: plan.rooms.length,
    doors: plan.doors.length,
    windows: plan.windows.length,
    objects: plan.objects.length,
    confidence: evidence.confidence,
    warnings: evidence.warnings,
    disconnected: evidence.disconnected,
  }
}
async function survey([file, dir, ...inputs], useVision) {
  const plan = checked(await json(file))
  const rooms = plan.rooms.map((r) => r.id)
  const sources = []
  let room
  for (let i = 0; i < inputs.length; i++) {
    const arg = inputs[i]
    if (arg === '--room') {
      room = inputs[++i]
      if (!rooms.includes(room)) throw Error('Unknown room id')
    } else if (arg === '--auto') room = undefined
    else sources.push({ file: arg, room, index: sources.length + 1 })
  }
  if (sources.length < 1 || sources.length > 48) throw Error('Choose 1 to 48 files per survey')
  const frames = []
  let limited = false
  const videos = sources.filter((s) => isVideo(s.file))
  if (videos.length > 4) throw Error('Up to 4 clips per survey')
  await withPixels(async (decode) => {
    async function frame(image, source, second) {
      const { rgba, preview } = await decode(image)
      const { room, index } = source
      const info = describe(rgba)
      frames.push({
        id: 'f' + String(frames.length + 1).padStart(3, '0'),
        source: index,
        second,
        preview,
        ...info,
        room,
        status: room ? 'measured' : 'unknown',
      })
      return info
    }
    for (const s of sources.filter((s) => !isVideo(s.file))) await frame(await sourceImage(s.file), s)
    const anchors = frames.filter((f) => f.room)
    for (const source of videos) {
      let last = -20,
        previous
      const count = await videoFrames(source.file, async (image, second) => {
        const info = await frame(image, source, second)
        if (previous && second - last < 8 && difference(info, previous) < 14) {
          frames.pop()
          return
        }
        const current = frames.at(-1)
        if (!current.room && anchors.length) {
          const sorted = anchors.map((a) => [a, difference(a, current)]).sort((a, b) => a[1] - b[1])
          const [[match, error]] = sorted,
            alternate = sorted.find(([a]) => a.room !== match.room)
          if (error < 23 && (!alternate || alternate[1] - error >= 5)) {
            current.room = match.room
            current.status = 'estimated'
            current.match = { frame: match.id, error }
          }
        }
        last = second
        previous = info
        if (frames.length >= 80) {
          limited = true
          return false
        }
      })
      if (count === 180) limited = true
      if (frames.length >= 80) break
    }
  })
  if (useVision) {
    const results = await vision(frames, 'labels')
    frames.forEach((f, i) => {
      f.labels = results[i].filter(({ label }) =>
        /sofa|table|chair|desk|bed|wardrobe|floor|cupboard|shelf|glass|mirror|wood|light|lamp|tv|television|computer|plant|kitchen|room|hall|bath|curtain|book|cabinet|sink|fridge|refrigerator|stove|vase|towel|rug|carpet|window|ceiling|wood|door|furniture|wall|tile|fabric|metal|plastic/.test(
          label,
        ),
      )
    })
  }
  const unknown = rooms.filter((room) => !frames.some((f) => f.room === room))
  const report = {
    rooms,
    unknown,
    limited,
    frames: frames.map(({ signature, preview, ...f }) => f),
    warnings: [
      'Check tentative wall and floor colours. Each preview is a visual reference, not a measured pose.',
    ],
  }
  await folder(dir, { 'survey.json': report, 'review.html': contacts({ rooms, frames, limited }) })
  return {
    frames: frames.length,
    estimated: frames.filter((f) => f.status === 'estimated').length,
    unassigned: frames.filter((f) => !f.room).length,
    unknown,
    limited,
    review: join(dir, 'review.html'),
  }
}
async function apply([file, decisions, out]) {
  const plan = checked(await json(file)),
    rows = await json(decisions),
    used = new Set()
  if (!out.endsWith('.json') || !Array.isArray(rows))
    throw Error('Expected review decisions and a new .json output')
  for (const row of rows) {
    if (row.apply !== true) continue
    const room = plan.rooms.find((r) => r.id === row.room)
    if (!room || used.has(room.id)) throw Error('Choose one reviewed finish per existing room')
    if (![row.wall, row.floor, row.floorType].every((v) => typeof v === 'string'))
      throw Error('Confirm both colours and a floor type')
    used.add(room.id)
    Object.assign(room, { wall: row.wall, floor: row.floor, floorType: row.floorType })
  }
  if (!used.size) throw Error('No approved finish in the review')
  await save(out, checked(plan))
  return { plan: out, rooms: [...used] }
}
async function compare([ref, candidate, dir, pose]) {
  const source = await sourceImage(ref)
  let target
  if (extname(candidate).toLowerCase() === '.json') {
    const plan = await json(candidate)
    if (pose) {
      const { at, yaw, pitch } = await json(pose)
      plan.spawn = { at, yaw, pitch }
    }
    target = { mime: 'image/png', bytes: await (await import('./browser.mjs')).snapshot(checked(plan)) }
  } else {
    if (pose) throw Error('Only plan captures accept an optional pose')
    target = await sourceImage(candidate)
  }
  const [a, b] = await withPixels(async (decode) => [
    await decode(source, 'compare'),
    await decode(target, 'compare'),
  ])
  const result = comparePixels(a, b)
  await folder(dir, { 'compare.html': comparison(a, b, result), 'difference.json': result.metrics })
  return { review: join(dir, 'compare.html'), ...result.metrics }
}

async function bench([left, right, dir, baseline, fov]) {
  const { stereo, toPLY, windowBench } = await import('./capture-stereo.mjs')
  const [a, b] = await withPixels(async (decode) => [
    await decode(await sourceImage(left), 'compare'),
    await decode(await sourceImage(right), 'compare'),
  ])
  const result = stereo(a, b, Number(baseline), Number(fov))
  await folder(dir, {
    'window.html': windowBench(a, result),
    'points.ply': toPLY(result.points),
    'stereo.json': result.stats,
  })
  return { review: join(dir, 'window.html'), ...result.stats }
}
export async function capture(args) {
  const useVision = ['trace', 'plan', 'survey'].includes(args[0]) && args.at(-1) === '--vision'
  const [mode, ...items] = useVision ? args.slice(0, -1) : args
  if (mode === '--help' || mode === '-h' || !mode)
    return console.log(
      JSON.stringify({
        commands: help,
        optional: 'Append --vision to trace/plan/survey for local macOS OCR or frame classification',
      }),
    )
  const usage = Object.hasOwn(help, mode) && help[mode].split(' ')
  if (
    !usage ||
    items.length < (mode === 'survey' ? 3 : usage.filter((arg) => !arg.startsWith('[')).length) ||
    (mode !== 'survey' && items.length > usage.length)
  )
    throw Error('Usage: loft5 capture --help')
  const result =
    mode === 'stereo'
      ? await bench(items)
      : mode === 'survey'
        ? await survey(items, useVision)
        : mode === 'apply'
          ? await apply(items)
          : mode === 'compare'
            ? await compare(items)
            : await outline(mode, items, useVision)
  console.log(JSON.stringify({ ok: true, ...result }))
}
