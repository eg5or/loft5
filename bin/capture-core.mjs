// Shared by the offline CLI and Studio. All inputs are plain data in image pixels or metres.
export const round = (x) => Math.round(x * 1e4) / 1e4
const coord = (a) => a.map(round)
const finite = (...nums) => nums.every(Number.isFinite)
const need = (condition, msg) => {
  if (!condition) throw Error(msg)
}
const median = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
const bounds = (points) => {
  const xs = points.map((p) => p[0]),
    zs = points.map((p) => p[1])
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]
}
function runLengths(n, on, min = 1) {
  const runs = []
  let start = -1
  for (let i = 0; i <= n; i++) {
    if (i < n && on(i)) {
      if (start === -1) start = i
    } else if (start !== -1) {
      if (i - start >= min) runs.push([start, i])
      start = -1
    }
  }
  return runs
}

// Find ridges of wall ink. A gap at a shared boundary may be an opening.
// An uninterrupted sum of dimensions or a text line alone is not enough.
function ridgeScan(width, height, ink, vertical, threshold) {
  const along = vertical ? height : width,
    across = vertical ? width : height
  const solid = (i, j) => ink[vertical ? j * width + i : i * width + j]
  const bands = runLengths(across, (i) => {
    let count = 0,
      longest = 0,
      run = 0
    for (let j = 0; j < along; j++) {
      if (solid(i, j)) {
        count++
        longest = Math.max(longest, ++run)
      } else run = 0
    }
    return count >= threshold * along && longest >= Math.max(7, threshold * along * 0.48)
  })
  return bands.map(([a, b]) => {
    const line = new Uint8Array(along)
    for (let j = 0; j < along; j++) {
      let votes = 0
      for (let i = a; i < b; i++) votes += solid(i, j)
      line[j] = +(votes / Math.max(1, b - a) >= 0.36)
    }
    return { center: (a + b) / 2, thickness: b - a, line }
  })
}
function wallDensity(band, from, to) {
  const start = Math.ceil(from.center + from.thickness / 2)
  const end = Math.floor(to.center - to.thickness / 2)
  let n = 0
  for (let k = start; k < end; k++) n += band.line[k]
  return n / Math.max(1, end - start)
}
export function traceRaster({ width, height, ink }, config = {}) {
  if (config.rectangles) {
    need(
      Array.isArray(config.rectangles) && config.rectangles.length > 0 && config.rectangles.length <= 256,
      'Provide 1 to 256 rectangles',
    )
    return { rectangles: config.rectangles, gaps: config.gaps ?? [], manual: true }
  }
  const cut = config.wallRatio ?? 0.14
  need(cut >= 0.05 && cut <= 0.9, 'wallRatio must be 0.05..0.9')
  const xs = ridgeScan(width, height, ink, true, cut),
    ys = ridgeScan(width, height, ink, false, cut)
  need(
    xs.length >= 2 && ys.length >= 2 && xs.length * ys.length <= 1024,
    'Inconclusive lines. Trace room rectangles in the review page or adjust wallRatio',
  )
  const minX = xs[0].center,
    minY = ys[0].center
  const seen = new Set(),
    rectangles = []
  // A flood fill over the grid joins cells across missing separators, including T junctions.
  function neighbours(x, y) {
    return [
      [x - 1, y, wallDensity(xs[x], ys[y], ys[y + 1])],
      [x + 1, y, wallDensity(xs[x + 1], ys[y], ys[y + 1])],
      [x, y - 1, wallDensity(ys[y], xs[x], xs[x + 1])],
      [x, y + 1, wallDensity(ys[y + 1], xs[x], xs[x + 1])],
    ]
  }
  const warnings = []
  for (let y = 0; y < ys.length - 1; y++)
    for (let x = 0; x < xs.length - 1; x++) {
      if (seen.has(x + ',' + y)) continue
      const queue = [[x, y]],
        cells = []
      let exterior = false
      for (let i = 0; i < queue.length; i++) {
        const [u, v] = queue[i]
        if (u < 0 || v < 0 || u >= xs.length - 1 || v >= ys.length - 1) {
          exterior = true
          continue
        }
        const id = u + ',' + v
        if (seen.has(id)) continue
        seen.add(id)
        cells.push([u, v])
        for (const [a, b, coverage] of neighbours(u, v)) if (coverage < 0.11) queue.push([a, b])
      }
      if (exterior) continue
      const [l, t, r, b] = bounds(cells)
      if ((r - l + 1) * (b - t + 1) !== cells.length) {
        warnings.push('Non-rectangular component omitted. Trace it as separate rectangles.')
        continue
      }
      rectangles.push([xs[l].center, ys[t].center, xs[r + 1].center, ys[b + 1].center])
    }
  need(rectangles.length, 'No rectangular room found. Use capture trace to mark the wall centres.')
  const gaps = []
  for (const vertical of [true, false]) {
    for (const band of vertical ? xs : ys) {
      const other = vertical ? ys : xs
      const from = vertical ? minY : minX
      const until = other.at(-1).center
      for (const [a, b] of runLengths(band.line.length, (i) => !band.line[i], Math.max(3, band.thickness))) {
        if (a <= from || b >= until) continue
        const mid = band.center
        gaps.push(
          vertical
            ? [
                [mid, a],
                [mid, b],
              ]
            : [
                [a, mid],
                [b, mid],
              ],
        )
      }
    }
  }
  return { rectangles, gaps: config.gaps ?? gaps, warnings }
}

function factor(span) {
  need(
    Array.isArray(span) && span.length === 2 && span.every((n) => finite(n) && n > 0),
    'Scale must be [distance in pixels, metres]',
  )
  return span[1] / span[0]
}
export function calibrate(trace, cfg = {}) {
  const x = factor(cfg.scaleX ?? cfg.scale),
    z = factor(cfg.scaleZ ?? cfg.scale ?? cfg.scaleX)
  const [left, top] = bounds(trace.rectangles.map((r) => r.slice(0, 2)))
  const scale = ([u, v]) => coord([(u - left) * x, (v - top) * z])
  const warnings = [...(trace.warnings ?? [])]
  if (!cfg.scaleZ) warnings.push('Z scale inferred from X. Confirm a second dimension.')
  if (Math.abs(x / z - 1) > 0.02) warnings.push('Nonuniform X/Z scaling applied. Check perspective.')
  const checks = (cfg.checks ?? []).map(({ a, b, meters }) => {
    const estimate = distance(scale(a), scale(b))
    need(finite(estimate, meters) && meters > 0, 'Invalid check span')
    const error = round(estimate - meters)
    if (Math.abs(error) > 0.03) warnings.push('Check span differs by more than 3 cm.')
    return { estimate: round(estimate), meters, error }
  })
  return {
    rectangles: trace.rectangles.map(([a, b, c, d]) => [...scale([a, b]), ...scale([c, d])]),
    gaps: trace.gaps.map(([a, b, ...details]) => [scale(a), scale(b), ...details]),
    scale: { x, z },
    checks,
    warnings,
    source: trace.manual ? 'trace' : 'image',
  }
}

function unitsScale(unit) {
  const factor = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048 }[unit]
  need(typeof factor === 'number', 'Specify source units as mm, cm, m, in or ft')
  return factor
}
export function dxf(text, cfg = {}) {
  // ASCII DXF subset. Lines on DOOR or WINDOW layers express a clear opening,
  // not a swing arc. Closed rectangular LWPOLYLINE entities encode room boundaries.
  const pairs = text
    .trim()
    .split(/\r?\n/)
    .map((x) => x.trim())
  need(pairs.length % 2 === 0 && pairs.length < 1e6, 'Invalid or oversized ASCII DXF')
  const entities = []
  let unit,
    entity,
    section = false
  for (let i = 0; i < pairs.length; i += 2) {
    const key = pairs[i],
      value = pairs[i + 1]
    if (key === '9' && value === '$INSUNITS' && pairs[i + 2] === '70')
      unit = { 1: 'in', 2: 'ft', 4: 'mm', 5: 'cm', 6: 'm' }[pairs[i + 3]]
    if (key === '2' && value === 'ENTITIES') section = true
    if (!section) continue
    if (key === '0') {
      if (value === 'ENDSEC') break
      entity = { kind: value }
      entities.push(entity)
    } else if (entity) (entity[key] ??= []).push(value)
  }
  const scale = unitsScale(cfg.units ?? unit)
  const rectangles = [],
    gaps = [],
    warnings = []
  for (const e of entities) {
    const layer = (e[8]?.[0] ?? '').toUpperCase()
    if (e.kind === 'LWPOLYLINE' && (/^ROOM/.test(layer) || !layer || layer === '0')) {
      need((Number(e[70]?.[0]) & 1) === 1 && !e[42]?.some(Number), 'Expected closed straight room outlines')
      const pts = e[10].map((x, i) => [+x * scale, -e[20][i] * scale])
      if (pts.length === 5 && distance(pts[0], pts[4]) < 1e-6) pts.pop()
      need(
        pts.length === 4 &&
          pts.every(([x, y], i) => {
            const [u, v] = pts[(i + 1) % 4]
            return (x === u) !== (y === v)
          }) &&
          new Set(pts.map(String)).size === 4,
        'A room must be an axis-aligned rectangle',
      )
      rectangles.push(coord(bounds(pts)))
    }
    if (e.kind === 'LINE' && /^(DOOR|WINDOW|OPENING)/.test(layer))
      gaps.push([
        coord([+e[10] * scale, -e[20] * scale]),
        coord([+e[11] * scale, -e[21] * scale]),
        layer.startsWith('WINDOW') ? 'window' : 'door',
      ])
  }
  need(rectangles.length, 'DXF requires closed axis-aligned LWPOLYLINE on a ROOM layer')
  return { rectangles, gaps, source: 'dxf', warnings, scale }
}

function surface(info) {
  const m = info.transform?.flat(),
    d = info.dimensions
  need(
    m?.length === 16 &&
      m.every(Number.isFinite) &&
      d?.length === 3 &&
      d.every(Number.isFinite) &&
      d[0] > 0.01,
    'Expected RoomPlan column-major 4x4 transforms and dimensions in metres',
  )
  return {
    x: m[12],
    z: m[14],
    y: m[13],
    dx: m[0],
    dz: m[2],
    w: d[0],
    h: d[1],
    d: d[2],
    category: Object.keys(info.category ?? {})[0],
  }
}
const shapes = {
  bed: ['box', 'bed.platform'],
  chair: ['sofa', 'chair.dine'],
  sofa: ['sofa', 'sofa.lagoon'],
  table: ['table'],
  storage: ['cabinet', 'cabinet.oak'],
  refrigerator: ['box', 'appliance.fridge'],
  television: ['box', 'appliance.tv'],
  stove: ['box', 'kitchen.range'],
  sink: ['box', 'kitchen.sink'],
  washerDryer: ['box'],
}

export function lidar(scan, cfg = {}) {
  const scans = scan.rooms ?? [scan]
  need(Array.isArray(scans) && scans.length > 0 && scans.length <= 128, 'Expected an array of room scans')
  need(new Set(scans.map((s) => s.story ?? 0)).size === 1, 'Split multiple stories before reconstruction')
  const longest = scans
    .flatMap((s) => s.walls ?? [])
    .map(surface)
    .sort((a, b) => b.w - a.w)[0]
  need(longest, 'Expected room walls in a shared coordinate frame')
  const angle = Math.atan2(longest.dz, longest.dx),
    c = Math.cos(angle),
    s = Math.sin(angle)
  const align = ({ x, z }) => [c * x + s * z, -s * x + c * z]
  const rectangles = [],
    gaps = [],
    heights = [],
    objects = [],
    warnings = [],
    unknown = []
  for (const room of scans) {
    const wallEnds = [],
      bottoms = []
    for (const w of room.walls.map(surface)) {
      const [x, z] = align(w),
        [dx, dz] = align({ x: w.dx, z: w.dz })
      need(
        Math.max(Math.abs(dx), Math.abs(dz)) > 0.997,
        'Non-orthogonal scan. Trace its footprint as rectangles.',
      )
      heights.push(w.h)
      bottoms.push(w.y - w.h / 2)
      for (const side of [-0.5, 0.5]) wallEnds.push([x + w.w * dx * side, z + w.w * dz * side])
    }
    const extent = bounds(wallEnds)
    need(
      room.walls.length >= 4 &&
        wallEnds.every(
          ([x, z]) =>
            Math.min(
              Math.abs(x - extent[0]),
              Math.abs(x - extent[2]),
              Math.abs(z - extent[1]),
              Math.abs(z - extent[3]),
            ) < 0.09,
        ),
      'Irregular walls. Split the footprint before importing.',
    )
    rectangles.push(coord(extent))
    const floor = median(bottoms)
    for (const [surfaces, type] of [
      [room.doors, 'door'],
      [room.openings, 'door'],
      [room.windows, 'window'],
    ]) {
      for (const w of (surfaces ?? []).map(surface)) {
        const [x, z] = align(w),
          [dx, dz] = align({ x: w.dx, z: w.dz })
        gaps.push([
          coord([x - w.w * 0.5 * dx, z - w.w * 0.5 * dz]),
          coord([x + w.w * 0.5 * dx, z + w.w * 0.5 * dz]),
          type,
          { sill: round(Math.max(0, w.y - w.h / 2 - floor)), height: round(w.h) },
        ])
      }
    }
    for (const o of (room.objects ?? []).map(surface)) {
      const shape = Object.hasOwn(shapes, o.category) && shapes[o.category]
      if (!shape) {
        unknown.push(o.category ?? 'unknown')
        continue
      }
      const [dx, dz] = align({ x: o.dx, z: o.dz })
      const yaw = (((Math.round(Math.atan2(dz, dx) / (Math.PI / 2)) % 4) + 4) % 4) * 90
      objects.push({
        id: 'item-' + (objects.length + 1),
        type: shape[0],
        asset: shape[1],
        at: coord(align(o)),
        size: coord([o.w, o.h, o.d]),
        yaw,
      })
    }
  }
  const height = round(median(heights))
  if (heights.some((h) => Math.abs(h - height) > 0.05))
    warnings.push('Ceiling heights differ. One median height used for this level.')
  if (unknown.length) warnings.push('Unmapped objects: ' + unknown.join(', '))
  return { source: 'lidar', scale: 1, rectangles, gaps, objects, height, warnings }
}

// Resolve near-coincident room sides to one centre line before cutting doors.
// Keep measured geometry out of the public plan's metadata and retain uncertainty in the sidecar.
export function assemble(data, cfg, checked) {
  const snap = cfg.snap ?? (data.source === 'lidar' ? 0.18 : 0.035)
  const height = cfg.height ?? data.height ?? 2.8
  need(
    finite(snap, height) && snap >= 0 && snap <= 0.35,
    'Check snapping tolerance and ceiling height in metres',
  )
  need(data.rectangles.length && data.rectangles.length <= 256, 'Expected 1..256 rooms')
  const warnings = [...(data.warnings ?? [])],
    discarded = [],
    snapped = []
  const rects = data.rectangles.map((r) => {
    need(
      r.length === 4 && finite(...r) && r[2] > r[0] && r[3] > r[1],
      'Use room rectangles [minX,minZ,maxX,maxZ]',
    )
    return [...r]
  })
  for (const axis of [0, 1]) {
    const coords = [...new Set(rects.flatMap((r) => [r[axis], r[axis + 2]]))].sort((a, b) => a - b)
    for (let i = 0; i < coords.length;) {
      let j = i
      while (j < coords.length && coords[j] - coords[i] <= snap) j++
      if (j - i > 1) {
        const from = coords.slice(i, j),
          to = round((from[0] + from.at(-1)) * 0.5)
        for (const r of rects) for (const k of [axis, axis + 2]) if (from.includes(r[k])) r[k] = to
        snapped.push({ axis, from, to })
      }
      i = j
    }
  }
  if (cfg.names)
    need(Array.isArray(cfg.names) && cfg.names.length === rects.length, 'Provide one name for each room')
  const rooms = rects.map(([x, z, r, b], i) => ({
    id: cfg.names?.[i] ?? 'r' + (i + 1),
    at: coord([x, z]),
    size: coord([r - x, b - z]),
  }))
  const doors = [],
    windows = []
  need(
    !data.gaps || (Array.isArray(data.gaps) && data.gaps.length <= 4096),
    'Too many openings. Revise line detection.',
  )
  for (const [a, b, type, dimensions] of data.gaps ?? []) {
    need(a.length === 2 && b.length === 2 && finite(...a, ...b), 'Expected opening endpoints [[x,z],[x,z]]')
    const [x, z] = coord([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])
    const width = round(distance(a, b)),
      axis = Math.abs(a[0] - b[0]) > Math.abs(a[1] - b[1]) ? 0 : 1,
      cross = 1 - axis
    const p = [x, z],
      hits = []
    for (const [i, r] of rects.entries()) {
      if (p[axis] - width / 2 < r[axis] + 0.04 - 1e-6 || p[axis] + width / 2 > r[axis + 2] - 0.04 + 1e-6)
        continue
      for (const k of [cross, cross + 2])
        if (Math.abs(r[k] - p[cross]) <= snap + 0.001) hits.push({ i, k, edge: r[k] })
    }
    if (Math.abs(a[cross] - b[cross]) > 0.08 || !hits.length || hits.length > 2) {
      discarded.push({ a, b, reason: 'off-wall' })
      continue
    }
    p[cross] = hits[0].edge
    if (
      hits.length === 2 &&
      hits[0].edge === hits[1].edge &&
      type !== 'window' &&
      width >= 0.6 &&
      width <= 10
    ) {
      if (doors.some((d) => distance(d.at, p) < 0.12)) continue
      doors.push({
        id: 'door-' + (doors.length + 1),
        at: p,
        width,
        between: hits.map(({ i }) => rooms[i].id),
      })
    } else if (hits.length === 1 && type !== 'door' && width >= 0.2) {
      const { i, k } = hits[0]
      const sill = dimensions?.sill ?? cfg.sill ?? 0.85
      const openingHeight = dimensions?.height ?? cfg.windowHeight ?? Math.min(1.55, height - sill - 0.05)
      const gap = {
        id: 'window-' + (windows.length + 1),
        room: rooms[i].id,
        side: ['west', 'north', 'east', 'south'][k],
        offset: round(p[axis] - rooms[i].at[axis]),
        width,
        sill,
        height: round(openingHeight),
      }
      if (
        windows.some(
          (w) => w.room === gap.room && w.side === gap.side && Math.abs(w.offset - gap.offset) < 0.12,
        )
      )
        continue
      windows.push(gap)
    } else discarded.push({ a, b, reason: 'unsupported-opening' })
  }
  if (discarded.length) warnings.push('Check rejected openings in evidence.json')
  const plan = {
    id: cfg.id ?? 'capture-' + globalThis.crypto.randomUUID(),
    version: 1,
    units: 'm',
    height,
    rooms,
    doors: cfg.doors ?? doors,
    windows: cfg.windows ?? windows,
    objects: cfg.objects ?? [],
    props: cfg.props ?? [],
  }
  if (cfg.style) plan.style = cfg.style
  if (cfg.spawn) plan.spawn = cfg.spawn
  else {
    outer: for (const r of rooms) {
      for (const [i, j] of [
        [0.5, 0.5],
        [0.25, 0.25],
        [0.75, 0.75],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.5, 0.8],
        [0.5, 0.2],
      ]) {
        const at = coord([r.at[0] + i * r.size[0], r.at[1] + j * r.size[1]])
        if (
          plan.objects.some(
            (o) => o?.size && o?.at && distance(at, o.at) < Math.hypot(o.size[0], o.size[2]) / 2 + 0.26,
          )
        )
          continue
        plan.spawn = { at, yaw: 0 }
        break outer
      }
    }
    if (!plan.spawn) throw Error('Specify spawn.at and spawn.yaw in your corrections')
  }
  if (data.objects && !cfg.objects) {
    for (const item of data.objects) {
      plan.objects.push(item)
      try {
        checked(plan)
      } catch {
        plan.objects.pop()
        discarded.push({ reason: 'adjust-object', item })
      }
    }
  }
  const status = data.source === 'dxf' ? 'measured' : 'estimated'
  const evidence = {
    source: data.source,
    scale: data.scale,
    checks: data.checks,
    confidence: {
      height: cfg.height != null ? 'measured' : data.height != null ? 'estimated' : 'assumed',
      outlines: status,
      doors: cfg.doors ? 'confirmed' : status,
      windows: cfg.windows ? 'confirmed' : status,
      furniture: cfg.objects ? 'confirmed' : data.objects?.length ? 'estimated' : 'unknown',
    },
    snapped,
    discarded,
    warnings,
  }
  if (data.source === 'image' || data.source === 'trace')
    warnings.push('Exterior gaps interpreted as glazing. Verify entrance doors and window heights.')
  if (snapped.length) warnings.push('Review adjusted wall axes in snapped.')
  if (data.source === 'lidar')
    warnings.push('Scan dimensions are approximate. Verify discarded objects, yaw and shared walls.')
  const validated = checked(plan)
  const reached = new Set([rooms[0].id])
  for (let pass = 0; pass < rooms.length; pass++)
    for (const d of plan.doors)
      if (d.between?.some((id) => reached.has(id))) for (const id of d.between) reached.add(id)
  evidence.disconnected = rooms.filter((r) => !reached.has(r.id)).map((r) => r.id)
  if (evidence.disconnected.length)
    warnings.push('Disconnected rooms detected. Mark internal openings or revise alignment.')
  return { plan: validated, evidence }
}
