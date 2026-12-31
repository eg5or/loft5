import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Plan } from '../src/types.js'

// Dressing belongs to the examples. The walkable shell, obstacles, lamps and
// doors all come from the two plans and work without these visual details.
export function dress(scene: T.Scene, plan: Plan) {
  const dusk = plan.rooms[0].id === 'studio'
  let seed = 155
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  const root = new T.Group()
  scene.add(root)
  const cube = new T.BoxGeometry()
  const timber = '#42291d'
  const ink = '#232525'
  const materials = new Map<string, T.MeshStandardMaterial>()
  function object(
    parent: T.Object3D,
    geometry: T.BufferGeometry,
    color: string | T.Material,
    x: number,
    y: number,
    z: number,
  ) {
    if (typeof color === 'string' && !materials.has(color))
      materials.set(color, new T.MeshStandardMaterial({ color, roughness: 0.7 }))
    const mesh = new T.Mesh(geometry, typeof color === 'string' ? materials.get(color)! : color)
    parent.add(mesh)
    mesh.position.set(x, y, z)
    return mesh
  }
  function box(
    parent: T.Object3D,
    color: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const mesh = object(parent, cube, color, x, y, z)
    mesh.scale.set(w, h, d)
    return mesh
  }
  function group(x: number, y: number, z: number, angle = 0) {
    const g = new T.Group()
    g.position.set(x, y, z)
    g.rotation.y = angle
    root.add(g)
    return g
  }
  function paint(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const c = canvas.getContext('2d')!
    draw(c)
    const t = new T.CanvasTexture(canvas)
    t.colorSpace = T.SRGBColorSpace
    t.anisotropy = 4
    return t
  }
  function film(c: CanvasRenderingContext2D, strength: number) {
    const im = c.getImageData(0, 0, c.canvas.width, c.canvas.height)
    for (let i = 0; i < im.data.length; i += 4) {
      const offset = (random() - 0.5) * strength
      for (let j = i; j < i + 3; j++) im.data[j] += offset
    }
    c.putImageData(im, 0, 0)
  }
  function flat(parent: T.Group, w: number, h: number, tex: T.Texture, glow = false) {
    return object(
      parent,
      new T.PlaneGeometry(w, h),
      glow
        ? new T.MeshBasicMaterial({ map: tex, toneMapped: false })
        : new T.MeshStandardMaterial({ map: tex, roughness: 0.85 }),
      0,
      0,
      0,
    )
  }
  function windowAt(x: number, z: number, w: number, angle = 0) {
    const h = plan.height - 0.66,
      g = group(x, h / 2 + 0.38, z, angle)
    // One corrugated curtain mesh for each selvage.
    for (const sign of [-1, 1]) {
      const drape = new T.PlaneGeometry(0.51, plan.height - 0.23, 60, 8)
      const points = drape.attributes.position
      for (let i = 0; i < points.count; i++) {
        const f = points.getX(i)
        points.setZ(i, 0.051 * Math.cos(52 * f) + 0.018 * Math.sin(16 * f))
        points.setX(i, f * (1 - 0.12 * points.getY(i)))
      }
      drape.computeVertexNormals()
      object(g, drape, dusk ? '#414353' : '#e3cfb2', (sign * w) / 2, 0, 0.107)
    }
    box(g, ink, 0, h / 2 + 0.09, 0.115, w + 0.61, 0.026, 0.026)
  }

  // The runtime owns the physical floor. A separate, cut rug cannot cover the full reflection.
  const warp = paint(768, 512, (c) => {
    c.fillStyle = dusk ? '#713629' : '#c6af8a'
    c.fillRect(0, 0, 768, 512)
    const thread = dusk ? '#e4b477' : '#5e4937'
    for (const [margin, size] of [
      [6, 3],
      [12, 1],
      [18, 6],
      [37, 2],
      [43, 2],
    ]) {
      c.strokeStyle = thread
      c.lineWidth = size
      c.strokeRect(margin, margin, 768 - 2 * margin, 512 - 2 * margin)
    }
    c.fillStyle = thread
    for (let i = 32; i < 740; i += 8) {
      for (const j of [25, 481]) c.fillRect(i, j, 3, 6)
      if (i < 482) for (const j of [25, 737]) c.fillRect(j, i, 6, 3)
    }
    for (let x = 0; x < 11; x++)
      for (let y = 0; y < 7; y++) {
        c.save()
        c.translate(84 + x * 60, 76 + y * 60)
        c.rotate(Math.PI / 4)
        c.fillStyle = (x + y) % 2 ? thread : dusk ? '#34272a' : '#95533e'
        c.fillRect(-6, -6, 12, 12)
        c.strokeStyle = thread
        c.lineWidth = 1.5
        if ((x + y) % 2 === 0) c.strokeRect(-15, -15, 30, 30)
        c.restore()
      }
    c.fillStyle = '#ffedd528'
    for (let n = 0; n < 768; n += 3) c.fillRect(n, 0, 1, 512)
    c.fillStyle = '#25180624'
    for (let n = 0; n < 512; n += 2) c.fillRect(0, n, 768, 1)
    film(c, 42)
  })
  const mat = flat(group(dusk ? 3.77 : -0.71, 0.001, dusk ? 3.14 : 2.06), 2.85, 1.9, warp)
  mat.rotation.x = -Math.PI * 0.5
  mat.userData.pickThrough = true
  function art(x: number, y: number, z: number, w: number, h: number, kind: number, angle = 0) {
    const g = group(x, y, z, angle)
    box(g, ink, 0, 0, -0.013, w + 0.045, h + 0.045, 0.035)
    const print = paint(360, 480, (c) => {
      c.fillStyle = kind === 1 ? '#182f39' : kind === 2 ? '#a34c3b' : '#fff6dc'
      c.fillRect(0, 0, 360, 480)
      c.fillStyle = kind === 1 ? '#fbd991' : kind === 2 ? '#f6c784' : '#ae4122'
      c.beginPath()
      c.arc(180, 161, kind === 2 ? 72 : 123, 0, Math.PI * 2)
      c.fill()
      if (kind === 1) {
        c.strokeStyle = '#e99d5f'
        c.lineWidth = 3
        for (let i = 0; i < 20; i++) {
          c.beginPath()
          c.ellipse(180, 240, 94, 152, (Math.PI * i) / 20, 0, Math.PI * 2)
          c.stroke()
        }
      } else if (kind === 2) {
        for (let i = 0; i < 19; i++) {
          c.beginPath()
          c.strokeStyle = '#edbd92'
          c.lineWidth = 4
          c.arc(180, 425, 57 + 6 * i, Math.PI, 0)
          c.stroke()
        }
      } else {
        for (let i = 0; i < 28; i++) {
          const r = 130 + 3 * i
          c.fillStyle = ['#365956', '#c48b51', '#1f2c32'][i % 3]
          c.beginPath()
          c.arc(i % 2 ? 34 : 326, 426 + 2 * i, r, Math.PI, 0)
          c.fill()
        }
        c.fillStyle = '#ffefd5'
        c.fillRect(0, 425, 360, 55)
      }
      c.fillStyle = kind === 1 ? '#ecc081' : '#132529'
      c.font = 'bold 14px sans-serif'
      c.fillText(kind === 1 ? 'ÉQUINOXE    /    Nº 02' : 'SOLEIL    /    Nº 01', 27, 458)
      film(c, 23)
    })
    flat(g, w, h, print).position.z = 0.006
  }
  if (dusk) {
    windowAt(3.43, 0.05, 4.35)
    windowAt(-1.85, 0.05, 2.1)
    art(6.72, 1.8, 3.35, 1.32, 1.57, 0, -Math.PI / 2)
    art(5.96, 1.8, 0.079, 0.81, 1.12, 1)
  } else {
    windowAt(-2.951, 2.86, 3.57, Math.PI / 2)
    windowAt(6.751, 2.63, 3.35, -Math.PI / 2)
    windowAt(-1.4, -3.55, 2.11)
    art(-1.38, 1.83, 0.078, 1, 1.33, 0)
    art(-0.17, 1.83, 0.078, 1, 1.33, 1)
    art(1.62, 1.8, -3.52, 1.26, 1.4, 2)
    art(2.92, 1.78, 1.14, 1.1, 1.33, 0, -Math.PI / 2)
    art(-1.88, 1.68, 5.51, 1.05, 1.45, 1, Math.PI)
  }
  const lamp = new T.PointLight(dusk ? '#95b8ff' : '#fff3d4', dusk ? 10 : 17, 6)
  lamp.userData.loftDay = true
  lamp.position.set(...((dusk ? [3.16, 2.15, 0.84] : [-2.15, 2.21, 2.74]) as [number, number, number]))
  root.add(lamp)
  if (dusk)
    scene.traverse((m) => {
      if (m instanceof T.HemisphereLight) {
        m.intensity = 0.55
        m.color.set('#abb9ee')
      }
      if (m instanceof T.DirectionalLight) m.intensity = 0.28
    })

  const fabric = paint(512, 512, (c) => {
    c.fillStyle = '#efece5'
    c.fillRect(0, 0, 512, 512)
    c.fillStyle = '#4429101c'
    for (let i = 0; i < 512; i += 4) {
      c.fillRect(i, 0, 1, 512)
      c.fillRect(0, i, 512, 1)
    }
    film(c, 58)
  })
  const grain = paint(512, 256, (c) => {
    c.fillStyle = '#ece1d9'
    c.fillRect(0, 0, 512, 256)
    for (let i = 0; i < 450; i++) {
      c.strokeStyle = random() > 0.36 ? '#31150b18' : '#ffffff21'
      c.beginPath()
      const y = random() * 256
      c.moveTo(0, y)
      c.bezierCurveTo(180, y + random() * 11, 270, y - 4 * random(), 512, y)
      c.stroke()
    }
    film(c, 25)
  })
  const colors = ['#d9b084', '#2b4444', '#b74e26', '#ebd2b2', '#1b2527', '#9e744f']
  function books(g: T.Group, x: number, z: number) {
    for (let i = 0; i < 4; i++) {
      const width = 0.33 + 0.02 * random()
      const y = 0.019 + i * 0.038
      const m = box(g, colors[i + 1], x, y, z, width, 0.038, 0.24)
      m.rotation.y = 0.31 + random() * 0.19
      const pages = box(g, '#ccb997', x, y, z, width - 0.004, 0.026, 0.242)
      pages.rotation.y = m.rotation.y
    }
  }
  function botanical(g: T.Group, x: number, z: number, s: number) {
    const pot = new T.Group()
    pot.scale.setScalar(s)
    pot.position.set(x, 0, z)
    g.add(pot)
    object(pot, new T.CylinderGeometry(0.125, 0.091, 0.2, 28), '#ddad80', 0, 0.1, 0)
    object(pot, new T.CylinderGeometry(0.116, 0.116, 0.01, 28), timber, 0, 0.2, 0)
    for (let i = 0; i < 16; i++) {
      const a = i * 2.39
      const leaf = new T.PlaneGeometry(1, 1, 4, 8)
      const points = leaf.attributes.position
      for (let j = 0; j < points.count; j++) {
        const f = points.getY(j) + 0.5
        const reach = (0.22 + i * 0.012) * Math.pow(f, 1.4)
        const height = f * (1.12 - i * 0.029) - 0.45 * f ** 3
        const width = points.getX(j) * 0.173 * Math.sin(f * Math.PI)
        points.setXYZ(j, width, height, reach + Math.abs(width) * 0.33)
      }
      leaf.computeVertexNormals()
      const m = object(pot, leaf, ['#24472c', '#668043', '#437041'][i % 3], 0, 0.182, 0)
      m.material.side = T.DoubleSide
      m.rotation.y = a
    }
  }
  for (const item of plan.objects) {
    const [x, z] = item.at,
      [w, h, d] = item.size
    const g = group(x, h, z, (-(item.yaw || 0) * Math.PI) / 180)
    const base = scene.getObjectByName(item.id)
    if (base) {
      base.add(g)
      g.position.set(0, h, 0)
      g.rotation.set(0, 0, 0)
    }
    base?.traverse((m) => {
      if (m instanceof T.Mesh && m.material instanceof T.MeshStandardMaterial && item.type !== 'lamp')
        m.material.map = item.type === 'sofa' ? fabric : grain
    })
    if (item.type === 'shelf') {
      const rows = Math.max(1, Math.round(h / 0.36))
      const transform = new T.Matrix4()
      const shelf = new T.InstancedMesh(cube, new T.MeshStandardMaterial(), rows * Math.ceil(w / 0.04))
      let i = 0
      for (let line = 0; line < rows; line++) {
        for (let left = -w / 2 + 0.065; left < w / 2 - 0.16;) {
          const thick = 0.04 + random() * 0.049
          const tall = ((h - 0.036) / rows) * (0.57 + random() * 0.27)
          shelf.setMatrixAt(
            i,
            transform
              .makeScale(thick, tall, d * 0.65)
              .setPosition(
                left + thick / 2,
                0.036 + ((h - 0.036) * line) / rows + tall / 2 - h,
                0.012 + random() * 0.019,
              ),
          )
          shelf.setColorAt(i++, new T.Color(colors[Math.floor(random() * colors.length)]))
          left += thick + 0.003 + (random() < 0.1 ? 0.23 : 0)
        }
      }
      shelf.count = i
      g.add(shelf)
    }
    if (item.type === 'sofa') {
      for (const sign of [-1, 1]) {
        const pillow = object(
          g,
          new RoundedBoxGeometry(0.49, 0.46, 0.19, 4, 0.09),
          sign > 0 ? '#ead6ae' : '#405344',
          sign * (w / 2 - 0.455),
          -0.49 * h + 0.203,
          -d * 0.13,
        )
        if (pillow.material instanceof T.MeshStandardMaterial) pillow.material.map = fabric
        pillow.rotation.set(-0.27, -sign * 0.38, sign * 0.205)
      }
    }
    if (item.type === 'table') {
      if (item.id === 'desk') books(g, -w * 0.31, 0.02)
      if (item.id !== 'reading-table') botanical(g, w * 0.31, -0.13, 0.54)
      if (item.id === 'desk')
        object(g, new T.CylinderGeometry(0.057, 0.044, 0.103, 24), '#f4dbc3', -0.045, 0.052, 0.095)
      if (item.id === 'desk')
        object(g, new T.CylinderGeometry(0.049, 0.049, 0.004, 24), timber, -0.045, 0.104, 0.095)
      if (item.id === 'editing' || item.id === 'desk') {
        box(g, ink, 0, 0.011, -0.14, 0.42, 0.022, 0.18)
        box(g, ink, 0, 0.16, -0.16, 0.08, 0.28, 0.05)
        box(g, ink, 0, 0.431, -0.16, 0.89, 0.52, 0.034)
        const screen = paint(512, 288, (c) => {
          const grad = c.createLinearGradient(0, 0, 512, 288)
          grad.addColorStop(0, '#1b778f')
          grad.addColorStop(1, '#111934')
          c.fillStyle = grad
          c.fillRect(0, 0, 512, 288)
          c.strokeStyle = '#73f7d8'
          c.lineWidth = 1.6
          for (let i = 0; i < 42; i++) {
            c.beginPath()
            for (let u = 0; u <= 512; u++)
              c.lineTo(u, 155 + Math.sin(u * 0.017 + i * 0.049) * (i * 3) + i - 43)
            c.stroke()
          }
        })
        flat(g, 0.85, 0.48, screen, true).position.set(0, 0.43, -0.14)
        box(g, ink, 0.05, 0.011, 0.233, 0.42, 0.022, 0.144)
      }
    }
    if (item.id === 'lowboard' || item.id === 'turntable') {
      books(g, -w * 0.23, 0.02)
      botanical(g, w * 0.21, 0, 0.87)
      if (item.type !== 'cabinet')
        for (let i = 0; i < 3; i++) {
          box(g, timber, (w * (i - 1)) / 3, -h / 2, d / 2 + 0.006, w / 3 - 0.016, h - 0.038, 0.02)
          box(g, '#c6a665', (w * (i - 1)) / 3, -h * 0.23, d / 2 + 0.026, 0.12, 0.02, 0.026)
        }
    }
    if (item.id === 'fern' || item.id === 'plant') botanical(g, 0, 0, 1.77)
  }
  // Keep the avatar and movable props out of the one-shot shadow map.
  function dynamic(node: T.Object3D | null): boolean {
    for (; node && node !== scene; node = node.parent)
      if (node.userData.loftId || node.userData.loftBody) return true
    return false
  }
  scene.traverse((m) => {
    if (m instanceof T.Mesh) {
      m.receiveShadow = true
      m.castShadow =
        m.parent !== scene &&
        !dynamic(m) &&
        m.material.type !== 'MeshBasicMaterial' &&
        !(m.geometry instanceof T.PlaneGeometry && m.geometry.parameters.width > 1)
    }
    if (!dusk && m instanceof T.HemisphereLight) m.intensity = 0.93
    if (m instanceof T.DirectionalLight) {
      m.intensity = dusk ? 0.58 : 1.55
      m.position.set(-6, 4.7, 5.9)
      m.target.position.set(1, 0, 2.4)
      m.castShadow = true
      Object.assign(m.shadow.camera, { left: -7, right: 7, bottom: -5, top: 5, near: 0.1, far: 23 })
      m.shadow.camera.updateProjectionMatrix()
      m.shadow.mapSize.set(1024, 1024)
      m.shadow.normalBias = 0.021
      m.shadow.bias = -0.0003
      m.shadow.radius = 3
      m.shadow.autoUpdate = false
      m.shadow.needsUpdate = true
    }
  })
  const pendantX = dusk ? 1.57 : 5.26
  const pendantZ = dusk ? 3 : 2.84
  const drop = plan.height - 2.23
  box(root, ink, pendantX, plan.height - drop * 0.5, pendantZ, 0.012, drop, 0.012)
  for (let i = 0; i < 4; i++) {
    const r = 0.29 - 0.056 * i
    object(
      root,
      new T.CylinderGeometry(r * 0.56, r, 0.084, 36),
      '#cc6438',
      pendantX,
      2.12 + 0.053 * i,
      pendantZ,
    )
  }
  object(
    root,
    new T.CylinderGeometry(0.27, 0.27, 0.016, 36),
    new T.MeshBasicMaterial({ color: '#fff4c2' }),
    pendantX,
    2.08,
    pendantZ,
  )
}
