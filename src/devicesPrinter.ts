import * as T from 'three'
import type { PrinterKit } from './devicesMedia.js'
import type { Station } from './devicesState.js'

type Batch = (parent: T.Group, roughness?: number, metalness?: number) => PrinterKit
const dark = '#1b2121',
  edge = '#394445',
  silk = '#908c81',
  steel = '#bbc3c2',
  slot = '#090e0e',
  rubber = '#121718',
  bronze = '#b5844a'
const { cos, sin, PI } = Math,
  tau = PI * 2
const { clamp, smoothstep } = T.MathUtils
const bedY = 0.298
const variants = [
  { ru: 'Спираль', en: 'Twist', height: 0.406, colour: '#dd7142' },
  { ru: 'Фонарь', en: 'Lantern', height: 0.357, colour: '#e7ccb0' },
  { ru: 'Прилив', en: 'Tide', height: 0.384, colour: '#56a9a0' },
]
const axisFront = (r: number, h: number, n = 20) => new T.CylinderGeometry(r, r, h, n).rotateX(PI / 2)
const axisRight = (r: number, h: number, n = 16) => new T.CylinderGeometry(r, r, h, n).rotateZ(PI / 2)
const ring = (r: number, t: number) => new T.TorusGeometry(r, t, 6, 36)

// The path is sampled once per job. It is also the growing shell's own
// vertex stream, so pausing or skipping a frame cannot desynchronise XY.
function printedShape(root: T.Group) {
  const detail = 84,
    turns = 68,
    segments = detail * turns
  const points = new T.BufferAttribute(new Float32Array((segments + detail + 2) * 3), 3)
  const colours = new T.BufferAttribute(new Float32Array(points.count * 3), 3)
  const index: number[] = []
  const centre = points.count - 1
  for (let i = 0; i < detail; i++) index.push(centre, i + 1, i)
  for (let i = detail; i < segments + detail; i++)
    index.push(i - detail, i, i + 1, i - detail, i + 1, i - detail + 1)
  const geometry = new T.BufferGeometry()
  geometry.setIndex(index)
  geometry.setAttribute('position', points)
  geometry.setAttribute('color', colours)
  const material = new T.MeshStandardMaterial({
    roughness: 0.43,
    metalness: 0.065,
    side: T.DoubleSide,
    vertexColors: true,
  })
  // Fine deposited bands vanish below a pixel. There is no separate mesh,
  // material or draw call per layer.
  material.customProgramCacheKey = () => 'loft5-pla-v1'
  material.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying float buildHeight;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nbuildHeight=position.y;',
      )
    shader.fragmentShader =
      'varying float buildHeight;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
     float line=buildHeight*418.;
     float deposition=1.-smoothstep(.24,.62,fwidth(line));
     diffuseColor.rgb*=1.-.19*deposition*(.5+.5*cos(line*6.283185));`,
      )
  }
  const part = new T.Mesh(geometry, material)
  part.position.y = bedY
  part.name = 'printer.part'
  root.add(part)
  const point = new T.Vector3(),
    next = new T.Vector3()
  function prepare(model: number) {
    const variant = variants[model]
    material.color.set(variant.colour)
    for (let i = 0; i <= segments + detail; i++) {
      const a = (tau * (i % detail)) / detail
      const t = clamp((i - detail) / (segments - detail), 0, 1)
      const flare = smoothstep(t, 0.91, 1)
      let r, bump
      if (model === 0) {
        bump = cos(a * 9 - t * 8.7)
        r = 0.096 + 0.072 * sin(PI * t ** 0.75) ** 2 - 0.032 * smoothstep(t, 0.52, 0.86) + 0.05 * flare
        r *= 1 + 0.105 * bump
      } else if (model === 1) {
        bump = Math.pow(Math.abs(sin(a * 6 + t * 0.47)), 0.59)
        r = (0.081 + 0.109 * sin(PI * t) ** 0.76) * (0.85 + 0.15 * bump)
      } else {
        bump = cos(a * 5 + sin(t * 5.7) * 1.3)
        r =
          (0.136 - 0.065 * sin(t * PI) ** 1.1 + 0.043 * flare) *
          (0.925 + 0.122 * bump + 0.044 * cos(14 * a - 4 * t))
      }
      points.setXYZ(i, r * cos(a), t * variant.height, r * sin(a))
      const value = 0.908 + 0.069 * bump - 0.23 * (1 - smoothstep(t, 0, 0.056))
      colours.setXYZ(i, value, value, value)
    }
    points.setXYZ(centre, 0, 0, 0)
    colours.setXYZ(centre, 0.52, 0.52, 0.52)
    points.needsUpdate = colours.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    geometry.computeBoundingBox()
    part.userData.design = variant.en
  }
  function trace(progress: number) {
    const n = Math.floor(segments * progress)
    geometry.setDrawRange(0, progress > 0 ? detail * 3 + 6 * n : 0)
    part.visible = progress > 0
    point.fromBufferAttribute(points, detail + n)
    if (n < segments) point.lerp(next.fromBufferAttribute(points, detail + n + 1), segments * progress - n)
    point.y += bedY
    return point
  }
  return { prepare, trace }
}

// Swept flexible PTFE guide. The spline and tube buffers are reused.
function feed(root: T.Group) {
  const n = 20,
    m = 6
  const p = new T.BufferAttribute(new Float32Array((n + 1) * m * 3), 3)
  const normal = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
  const idx: number[] = []
  for (let i = 0; i < n; i++)
    for (let j = 0; j < m; j++) {
      const a = i * m + j,
        b = i * m + ((j + 1) % m)
      idx.push(a, b, a + m, a + m, b, b + m)
    }
  const g = new T.BufferGeometry()
  g.setIndex(idx)
  g.setAttribute('position', p)
  g.setAttribute('normal', normal)
  const tube = new T.Mesh(g, new T.MeshStandardMaterial({ color: '#adb6ab', roughness: 0.38 }))
  tube.name = 'printer.feed'
  tube.frustumCulled = false
  root.add(tube)
  const curve = new T.CubicBezierCurve3(
    new T.Vector3(0.175, 1.083, -0.221),
    new T.Vector3(0.318, 0.903, -0.21),
    new T.Vector3(),
    new T.Vector3(),
  )
  const axis = new T.Vector3(),
    right = new T.Vector3(),
    out = new T.Vector3(),
    offset = new T.Vector3(),
    at = new T.Vector3()
  return (head: T.Vector3) => {
    curve.v3.copy(head)
    curve.v3.y += 0.153
    curve.v2.copy(curve.v3)
    curve.v2.y = Math.min(1.13, curve.v2.y + 0.26)
    right.set(1, 0, 0)
    for (let i = 0; i <= n; i++) {
      const t = i / n
      curve.getPoint(t, at)
      axis.subVectors(curve.v1, curve.v0).multiplyScalar((1 - t) ** 2)
      axis.addScaledVector(offset.subVectors(curve.v2, curve.v1), 2 * t * (1 - t))
      axis.addScaledVector(offset.subVectors(curve.v3, curve.v2), t * t).normalize()
      out.crossVectors(axis, right).normalize()
      right.crossVectors(out, axis).normalize()
      for (let j = 0; j < m; j++) {
        const a = (j * tau) / m
        offset.copy(right).multiplyScalar(cos(a)).addScaledVector(out, sin(a))
        normal.setXYZ(i * m + j, offset.x, offset.y, offset.z)
        offset.multiplyScalar(0.0042).add(at)
        p.setXYZ(i * m + j, offset.x, offset.y, offset.z)
      }
    }
    p.needsUpdate = true
    normal.needsUpdate = true
  }
}

function screen(root: T.Group) {
  if (typeof document === 'undefined') return
  const canvas = document.createElement('canvas')
  canvas.width = 544
  canvas.height = 178
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return
  const ru = typeof navigator === 'undefined' || navigator.language.startsWith('ru')
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.generateMipmaps = false
  map.minFilter = T.LinearFilter
  const panel = new T.Mesh(
    new T.PlaneGeometry(0.361, 0.118),
    new T.MeshBasicMaterial({ map, toneMapped: false }),
  )
  panel.name = 'printer.lcd'
  panel.position.set(-0.042, 0.149, 0.397)
  root.add(panel)
  let displayed = ''
  return (model: number, progress: number, active: boolean) => {
    const percent = progress >= 1 ? 100 : Math.floor(progress * 100)
    const status = progress === 1 ? 3 : active ? 1 : progress > 0 ? 2 : 0
    const key = model + '-' + percent + '-' + status
    if (displayed === key) return
    displayed = key
    const label = ru ? ['E  СТАРТ', 'ПЕЧАТЬ', 'ПАУЗА', 'ГОТОВО'] : ['E  START', 'PRINTING', 'PAUSED', 'DONE']
    const colour = ['#d0d5ca', '#b3dcba', '#ffb96a', '#a7dfca'][status]
    ctx.fillStyle = '#0c1919'
    ctx.fillRect(0, 0, 544, 178)
    ctx.fillStyle = colour
    ctx.font = 'bold 30px sans-serif'
    ctx.fillText(label[status], 22, 47)
    ctx.fillStyle = '#e9e9dc'
    ctx.font = '38px sans-serif'
    ctx.fillText(ru ? variants[model].ru : variants[model].en, 22, 101)
    ctx.fillStyle = colour
    ctx.font = 'bold 83px monospace'
    ctx.textAlign = 'right'
    ctx.fillText(percent + '%', 526, 96)
    ctx.textAlign = 'left'
    ctx.fillStyle = '#304747'
    ctx.fillRect(22, 130, 500, 18)
    ctx.fillStyle = colour
    ctx.fillRect(22, 130, Math.round(progress * 500), 18)
    map.needsUpdate = true
  }
}

function chassis(rig: T.Group, batch: Batch, paint: string) {
  const frame = batch(rig, 0.48, 0.27)
  frame.box(0, 0.134, 0, 0.79, 0.221, 0.758, paint, 0.018)
  frame.box(0, 0.241, 0, 0.793, 0.02, 0.766, dark, 0.007)
  frame.box(0, 0.068, 0.38, 0.754, 0.01, 0.004, slot)
  frame.box(-0.042, 0.149, 0.384, 0.393, 0.149, 0.024, slot, 0.009)
  frame.add(axisFront(0.049, 0.016, 32), 0.229, 0.15, 0.378, slot)
  frame.add(axisFront(0.041, 0.019, 32), 0.229, 0.15, 0.387, silk)
  frame.add(axisFront(0.037, 0.005, 32), 0.229, 0.15, 0.397, dark)
  frame.box(0.229, 0.177, 0.4, 0.004, 0.014, 0.001, steel)
  for (let i = 0; i < 11; i++) frame.box(-0.348 + i * 0.007, 0.149, 0.38, 0.003, 0.085, 0.003, slot)
  for (const side of [-1, 1]) {
    for (let i = 0; i < 14; i++) frame.box(side * 0.395, 0.149, -0.283 + i * 0.017, 0.003, 0.099, 0.009, slot)
    // A narrow lip around the aluminium extrusion catches the window light.
    for (const end of [-1, 1]) {
      const x = side * 0.363,
        z = end * 0.353
      frame.cylinder(side * 0.333, 0.013, end * 0.326, 0.039, 0.026, rubber)
      frame.box(x, 0.702, z, 0.046, 0.928, 0.046, edge, 0.003)
      frame.box(x, 0.682, z + 0.023, 0.011, 0.875, 0.002, slot)
      frame.box(x + side * 0.023, 0.682, z, 0.002, 0.875, 0.01, slot)
      frame.box(x, 0.281, z, 0.057, 0.062, 0.054, dark, 0.005)
      frame.box(x, 1.135, z, 0.059, 0.073, 0.06, dark, 0.005)
      frame.cylinder(side * 0.318, 0.702, z, 0.008, 0.858, steel)
      for (const y of [0.301, 1.107]) frame.cylinder(side * 0.318, y, z, 0.014, 0.037, silk)
      frame.box(side * 0.275, 0.266, end * 0.271, 0.041, 0.045, 0.042, dark, 0.004)
      frame.box(side * 0.276, 0.294, end * 0.298, 0.053, 0.01, 0.025, silk, 0.004)
    }
    frame.box(0.363 * side, 1.144, 0, 0.046, 0.047, 0.722, edge)
    frame.box(0.363 * side, 1.145, 0, 0.047, 0.011, 0.67, slot)
    frame.box(0, 1.144, 0.353 * side, 0.691, 0.047, 0.046, paint)
    frame.box(0, 1.143, 0.376 * side, 0.664, 0.012, 0.002, slot)
    frame.box(0.308 * side, 0.339, -0.342, 0.079, 0.119, 0.078, dark, 0.004)
    frame.cylinder(0.308 * side, 0.415, -0.342, 0.019, 0.034, bronze)
  }
  // Heater, magnetic sheet, surface grid and wiping brush.
  frame.box(0, 0.278, 0, 0.605, 0.018, 0.604, slot, 0.004)
  frame.box(0, 0.289, 0, 0.601, 0.009, 0.603, silk, 0.004)
  frame.box(0, 0.295, 0, 0.595, 0.006, 0.595, '#343c3d')
  for (let i = -5; i <= 5; i++) {
    frame.box(0.05 * i, 0.29805, 0, 0.001, 0.0001, 0.55, '#73756e')
    frame.box(0, 0.29808, 0.05 * i, 0.55, 0.0001, 0.001, '#73756e')
  }
  frame.box(0.244, 0.306, -0.208, 0.058, 0.019, 0.063, bronze)
  frame.box(0.244, 0.321, -0.208, 0.052, 0.011, 0.055, '#775638')
  frame.box(0, 0.707, -0.372, 0.656, 0.847, 0.015, '#424d4b')
  for (let i = 0; i < 9; i++) frame.box(-0.236 + i * 0.059, 0.715, -0.362, 0.002, 0.715, 0.006, edge)
  frame.box(0.175, 1.081, -0.279, 0.035, 0.04, 0.143, paint, 0.004)
  frame.add(axisFront(0.018, 0.014), 0.175, 1.083, -0.207, bronze)
  frame.add(axisFront(0.025, 0.219), -0.15, 0.977, -0.258, silk)
  frame.finish()!.name = 'printer.chassis'
  const screws = new T.InstancedMesh(
    new T.CylinderGeometry(0.006, 0.006, 0.0025, 8).rotateX(PI / 2),
    new T.MeshStandardMaterial({ color: silk, metalness: 0.65, roughness: 0.36 }),
    20,
  )
  let n = 0
  const mat = new T.Matrix4()
  for (const side of [-1, 1]) {
    for (const y of [0.057, 0.212]) screws.setMatrixAt(n++, mat.makeTranslation(side * 0.367, y, 0.38))
    for (const y of [0.263, 0.3, 1.119, 1.151])
      screws.setMatrixAt(n++, mat.makeTranslation(side * 0.363, y, 0.384))
    for (const y of [0.087, 0.209])
      screws.setMatrixAt(n++, mat.makeTranslation(-0.042 + side * 0.187, y, 0.396))
  }
  screws.name = 'printer.bolts'
  screws.count = n
  rig.add(screws)
}

function reelWithFilament(rig: T.Group, batch: Batch) {
  const reel = new T.Group()
  reel.position.set(-0.15, 0.977, -0.285)
  reel.name = 'printer.spool'
  rig.add(reel)
  const spool = batch(reel, 0.58, 0.12)
  spool.add(axisFront(0.143, 0.008, 48), 0, 0, -0.055, dark)
  spool.add(axisFront(0.032, 0.119, 32), 0, 0, 0, dark)
  spool.add(axisFront(0.021, 0.013, 24), 0, 0, 0.064, bronze)
  spool.add(axisFront(0.012, 0.008, 18), 0, 0, 0.072, slot)
  spool.add(ring(0.137, 0.008), 0, 0, 0.056, edge)
  for (let i = 0; i < 6; i++) {
    const a = (tau * i) / 6
    spool.add(new T.BoxGeometry(0.111, 0.016, 0.009).rotateZ(a), 0.081 * cos(a), 0.081 * sin(a), 0.056, edge)
  }
  spool.add(new T.BoxGeometry(0.034, 0.009, 0.001), 0.084, 0, 0.0615, steel)
  spool.finish()
  const strand = new T.MeshStandardMaterial({ color: variants[0].colour, roughness: 0.56 })
  const roll = new T.Mesh(axisFront(0.124, 0.093, 44), strand)
  roll.name = 'printer.filament'
  reel.add(roll)
  const filament = new T.Mesh(
    new T.TubeGeometry(
      new T.CatmullRomCurve3([
        new T.Vector3(-0.15, 1.084, -0.276),
        new T.Vector3(0.01, 1.109, -0.256),
        new T.Vector3(0.175, 1.086, -0.229),
      ]),
      12,
      0.0024,
      6,
      false,
    ),
    strand,
  )
  rig.add(filament)
  return (model: number, t: number) => {
    strand.color.set(variants[model].colour)
    reel.rotation.z = -t * 13.9
    roll.scale.x = roll.scale.y = 1 - t * 0.073
  }
}

function carriage(rig: T.Group, batch: Batch, paint: string) {
  const portal = new T.Group(),
    cross = new T.Group(),
    head = new T.Group()
  portal.name = 'printer.gantry'
  cross.name = 'printer.carriage'
  head.name = 'printer.head'
  rig.add(portal)
  portal.add(cross)
  cross.add(head)
  const mount = batch(portal, 0.33, 0.41)
  const bridge = batch(cross, 0.36, 0.33)
  for (const side of [-1, 1]) {
    mount.box(0.318 * side, 0.094, 0, 0.038, 0.038, 0.71, dark)
    mount.add(axisFront(0.007, 0.687), 0.289 * side, 0.109, 0, steel)
    mount.add(axisFront(0.007, 0.687), 0.289 * side, 0.067, 0, silk)
    mount.box(0.312 * side, 0.124, 0, 0.011, 0.003, 0.661, slot)
    for (const end of [-1, 1]) {
      mount.box(0.317 * side, 0.089, 0.351 * end, 0.062, 0.085, 0.051, paint, 0.006)
      mount.cylinder(0.318 * side, 0.137, end * 0.353, 0.014, 0.015, bronze)
      mount.cylinder(0.303 * side, 0.124, end * 0.328, 0.014, 0.018, slot)
    }
    bridge.box(0.294 * side, 0.092, 0, 0.069, 0.083, 0.086, edge, 0.006)
    bridge.cylinder(0.27 * side, 0.124, -0.03, 0.014, 0.026, bronze)
  }
  bridge.add(axisRight(0.007, 0.566), 0, 0.085, -0.055, steel)
  bridge.add(axisRight(0.007, 0.566), 0, 0.057, -0.055, steel)
  bridge.box(0, 0.12, -0.051, 0.543, 0.012, 0.004, rubber)
  bridge.box(0, 0.12, -0.021, 0.543, 0.012, 0.004, rubber)
  bridge.box(0, 0.097, -0.068, 0.553, 0.01, 0.01, dark)
  mount.finish()
  bridge.finish()
  const extruder = batch(head, 0.36, 0.29)
  extruder.box(0, 0.089, -0.002, 0.122, 0.098, 0.117, paint, 0.012)
  extruder.box(0, 0.088, 0.055, 0.107, 0.079, 0.008, rubber, 0.006)
  extruder.cylinder(0, 0.006, 0, 0.0018, 0.012, bronze, 4.6)
  extruder.box(0, 0.019, 0, 0.039, 0.013, 0.028, '#ba6738', 0.003)
  for (let i = 0; i < 4; i++) extruder.cylinder(0, 0.027 + 0.005 * i, 0, 0.018, 0.003, steel)
  extruder.cylinder(0, 0.144, 0, 0.012, 0.016, silk)
  extruder.add(ring(0.034, 0.003), 0, 0.088, 0.061, slot)
  extruder.add(axisFront(0.012, 0.009), 0, 0.088, 0.063, silk)
  for (let i = -3; i <= 3; i++)
    extruder.box(0, 0.088 + 0.008 * i, 0.068, 0.062 - 0.003 * i * i, 0.003, 0.002, edge)
  for (const side of [-1, 1])
    for (const end of [-1, 1])
      extruder.add(axisFront(0.003, 0.003, 8), side * 0.046, 0.088 + end * 0.031, 0.06, steel)
  extruder.box(-0.042, 0.039, 0.053, 0.029, 0.006, 0.008, bronze)
  extruder.finish()
  const fan = new T.InstancedMesh(
    new T.BoxGeometry(0.024, 0.009, 0.003),
    new T.MeshStandardMaterial({ color: '#636b6a' }),
    7,
  )
  const blade = new T.Matrix4()
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * tau
    fan.setMatrixAt(i, blade.makeRotationZ(a + 0.42).setPosition(0.021 * cos(a), 0.021 * sin(a), 0))
  }
  fan.position.set(0, 0.088, 0.062)
  head.add(fan)
  return { portal, cross, head, fan }
}

export function printer(root: T.Group, station: Station, batch: Batch) {
  const rig = new T.Group()
  rig.name = 'loft5.printer'
  // Do not inherit the host box's 'wood' finish. Zone-specific clones would
  // replace the deposition shader and retain the previous reel's colour.
  rig.userData.surface = 'machine'
  const [w, h, d] = station.o.size
  rig.scale.set(w / 0.8, h / 1.2, d / 0.8)
  root.add(rig)
  const paint = station.o.color ?? '#465050'
  chassis(rig, batch, paint)
  const { portal, cross, head, fan } = carriage(rig, batch, paint)
  const spool = reelWithFilament(rig, batch),
    part = printedShape(rig),
    flex = feed(rig),
    panel = screen(rig)
  const location = new T.Vector3(),
    park = new T.Vector3(0.2, 0.437, -0.194)
  const strip = new T.Mesh(
    new T.BoxGeometry(0.612, 0.006, 0.012),
    new T.MeshBasicMaterial({ toneMapped: false }),
  )
  strip.name = 'printer.strip'
  strip.position.set(0, 1.118, 0.351)
  rig.add(strip)
  let model = 0,
    last = -1,
    previous = false,
    parked = false,
    finishTime = 0
  part.prepare(model)
  return (time: number) => {
    const progress = clamp(station.progress, 0, 1),
      active = station.active
    if (last === progress && previous === active && (progress !== 1 || parked)) return
    if (last === 1 && progress < 1) {
      model = (model + 1) % variants.length
      part.prepare(model)
      parked = false
    }
    if (progress === 1 && last !== 1) finishTime = time
    const cursor = part.trace(progress)
    location.copy(cursor)
    if (!progress && !active) location.copy(park)
    if (progress === 1) {
      const dt = time - finishTime
      location.y += 0.074 * smoothstep(dt, 0, 0.24)
      location.x = T.MathUtils.lerp(location.x, 0.204, smoothstep(dt, 0.18, 0.77))
      location.z = T.MathUtils.lerp(location.z, -0.115, smoothstep(dt, 0.18, 0.77))
      parked = dt >= 0.77
    }
    head.position.x = location.x
    cross.position.z = location.z
    portal.position.y = location.y
    fan.rotation.z = progress * 625
    flex(location)
    spool(model, progress)
    panel?.(model, progress, active)
    strip.material.color.setHex(
      progress === 1 ? 0x9de8d1 : active ? 0xffefbf : progress ? 0xd89a4a : 0x46534a,
    )
    last = progress
    previous = active
  }
}
