import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Station, Thing } from './devicesState.js'
import type { Loose } from './furniture.js'

// Batch the fixed pieces of each moving part. A fridge door, its handle,
// hinges and gasket share a draw, independent from the opposite hinge.
function parts(parent: T.Group, roughness = 0.47, metalness = 0.16) {
  const pieces: T.BufferGeometry[] = []
  const color = new T.Color()
  function add(g: T.BufferGeometry, x: number, y: number, z: number, hex: string) {
    g.translate(x, y, z)
    const colors = new T.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3)
    color.set(hex)
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, color.r, color.g, color.b)
    g.setAttribute('color', colors)
    if (g.index) {
      const old = g
      g = g.toNonIndexed()
      old.dispose()
    }
    pieces.push(g)
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, tint: string, r = 0) {
    add(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d), x, y, z, tint)
  }
  function cylinder(x: number, y: number, z: number, r: number, h: number, tint: string, taper = 1) {
    add(new T.CylinderGeometry(r * taper, r, h, 18), x, y, z, tint)
  }
  function finish() {
    if (!pieces.length) return
    const merged = mergeGeometries(pieces)!
    const mesh = new T.Mesh(merged, new T.MeshStandardMaterial({ vertexColors: true, metalness, roughness }))
    parent.add(mesh)
    for (const g of pieces) g.dispose()
    return mesh
  }
  return { box, cylinder, finish }
}

const ink = '#201f1d',
  chrome = '#b9b8b2',
  wood = '#754426',
  brass = '#a8864d'
const cream = '#ede8dc'
function plane(parent: T.Group, w: number, h: number, x: number, y: number, z: number, mat: T.Material) {
  const mesh = new T.Mesh(new T.PlaneGeometry(w, h), mat)
  mesh.position.set(x, y, z)
  parent.add(mesh)
  return mesh
}

function coldStore(root: T.Group, s: Station) {
  const [w, h, d] = s.o.size,
    body = parts(root, 0.37, 0.31)
  const interior = new T.Group()
  root.add(interior)
  const storage = parts(interior, 0.38, 0.07)
  body.box(0, h * 0.48, -d * 0.458, w * 0.964, h * 0.91, d * 0.082, '#bbbdb9')
  body.box(0, h * 0.024, 0, w * 0.95, h * 0.048, d * 0.88, ink)
  body.box(0, h * 0.934, -d * 0.072, w, h * 0.128, d * 0.856, s.o.color ?? '#79817e', 0.015)
  body.box(0, h * 0.15, -d * 0.072, w, h * 0.22, d * 0.856, s.o.color ?? '#79817e', 0.015)
  for (const side of [-1, 1]) {
    body.box(
      side * w * 0.473,
      h * 0.55,
      -d * 0.072,
      w * 0.054,
      h * 0.865,
      d * 0.856,
      s.o.color ?? '#616864',
      0.009,
    )
    storage.box(side * w * 0.442, h * 0.57, -d * 0.06, w * 0.012, h * 0.66, d * 0.818, '#f1f0eb')
  }
  for (let i = 0; i < 11; i++)
    body.box((i - 5) * w * 0.067, h * 0.043, d * 0.36, w * 0.03, h * 0.024, 0.003, ink)
  storage.box(0, h * 0.58, -d * 0.408, w * 0.895, h * 0.66, 0.025, '#e5e9e9')
  for (let row = 0; row < 5; row++) {
    const y = (0.261 + row * 0.149) * h
    storage.box(0, y, -0.031 * d, w * 0.895, h * 0.009, 0.714 * d, '#b3c2bf')
    storage.box(0, y, 0.327 * d, w * 0.895, h * 0.013, 0.025, '#eff0ec')
    if (row === 4) break
    const t = y + h * 0.0045
    if (row === 0) {
      for (const side of [-1, 1]) {
        storage.box(
          side * w * 0.216,
          t + 0.053 * h,
          0.018 * d,
          0.413 * w,
          h * 0.103,
          0.56 * d,
          '#789394',
          0.012,
        )
        storage.box(side * w * 0.216, t + 0.09 * h, 0.306 * d, 0.205 * w, h * 0.009, 0.034 * d, '#d7e5df')
      }
    } else if (row === 1) {
      for (let i = 0; i < 5; i++) {
        const x = (i - 2) * w * 0.14
        storage.cylinder(
          x,
          t + 0.036 * h,
          0.17 * d,
          w * 0.051,
          h * 0.072,
          i % 2 ? '#903f2b' : '#d89d43',
          0.985,
        )
        storage.cylinder(x, t + 0.076 * h, 0.17 * d, w * 0.052, 0.009 * h, '#dbd0b1')
        storage.cylinder(x, t + 0.031 * h, 0.17 * d, w * 0.052, 0.026 * h, cream)
      }
    } else {
      for (let i = 0; i < (row === 2 ? 6 : 3); i++) {
        const x = w * (i * 0.126 - 0.32)
        storage.cylinder(x, t + 0.041 * h, 0.15 * d, w * 0.057, h * 0.082, row === 2 ? '#557847' : '#ead8b8')
        storage.cylinder(
          x,
          t + 0.09 * h,
          0.15 * d,
          w * 0.057,
          0.018 * h,
          row === 2 ? '#557847' : '#ead8b8',
          0.36,
        )
        storage.cylinder(x, t + 0.109 * h, 0.15 * d, w * 0.021, 0.023 * h, row === 2 ? '#926e38' : '#be6c3a')
        storage.cylinder(x, t + 0.042 * h, 0.15 * d, w * 0.058, 0.031 * h, row === 2 ? '#daca9b' : '#6089a5')
      }
      if (row === 3)
        for (let i = 0; i < 2; i++)
          storage.box(
            0.232 * w,
            t + (0.014 + 0.028 * i) * h,
            0.065 * d,
            0.303 * w,
            0.026 * h,
            0.34 * d,
            i ? '#c19864' : '#e3ce9e',
            0.01,
          )
    }
  }
  body.finish()
  storage.finish()
  const light = new T.MeshBasicMaterial({ color: new T.Color(1.48, 1.56, 1.72) })
  plane(interior, 0.62 * w, 0.015 * h, 0, 0.852 * h, 0.17 * d, light).rotation.x = 0.67
  const hinges = [-1, 1].map((side) => {
    const leaf = new T.Group()
    leaf.position.set(side * w * 0.493, 0, 0.41 * d)
    root.add(leaf)
    const door = parts(leaf, 0.3, 0.34)
    const x = -side * 0.245 * w
    door.box(x, 0.525 * h, -0.043 * d, w * 0.482, 0.943 * h, d * 0.034, '#373e3b', 0.004)
    door.box(x, 0.524 * h, 0.004 * d, w * 0.487, h * 0.948, d * 0.084, s.o.color ?? '#69716c', 0.015)
    door.box(-side * 0.424 * w, 0.492 * h, 0.072 * d, 0.024 * w, 0.442 * h, 0.036 * d, brass, 0.008)
    for (const sign of [-1, 1])
      door.box(
        -side * 0.424 * w,
        (0.492 + sign * 0.183) * h,
        0.053 * d,
        0.032 * w,
        0.022 * h,
        0.045 * d,
        brass,
        0.005,
      )
    if (side < 0) {
      door.box(x, 0.79 * h, 0.047 * d, w * 0.177, 0.048 * h, 0.006, ink, 0.003)
      for (let i = 0; i < 4; i++)
        door.box(x + (i - 1.5) * 0.021 * w, 0.79 * h, 0.053 * d, w * 0.012, h * 0.012, 0.004, '#d1ede9')
    }
    door.finish()
    return { leaf, side }
  })
  return () => {
    const a = s.progress * s.progress * (3 - 2 * s.progress)
    interior.visible = a > 0.001
    for (const { leaf, side } of hinges) leaf.rotation.y = side * a * 1.52
    light.color.setRGB(1.52, 1.61, 1.74).multiplyScalar(Math.min(a * 5, 1))
  }
}

// The photograph never leaves the running tab. A single downsampled texture
// serves both the camera's LCD and linked displays.
export function photoBuffer() {
  let tex: T.CanvasTexture | undefined
  let count = 0
  const screens = new Set<() => void>()
  function capture(canvas: HTMLCanvasElement) {
    if (typeof document === 'undefined' || !canvas.width || !canvas.height) return false
    const dest = (tex?.image as HTMLCanvasElement | undefined) ?? document.createElement('canvas')
    const ctx = dest.getContext('2d', { alpha: false })
    if (!ctx) return false
    dest.width = 960
    dest.height = 540
    const zoom = Math.max(dest.width / canvas.width, dest.height / canvas.height)
    const w = canvas.width * zoom,
      h = canvas.height * zoom
    ctx.drawImage(canvas, (960 - w) / 2, (540 - h) / 2, w, h)
    if (!tex) {
      tex = new T.CanvasTexture(dest)
      tex.colorSpace = T.SRGBColorSpace
    }
    tex.needsUpdate = true
    count++
    for (const refresh of screens) refresh()
    return true
  }
  return {
    capture,
    get texture() {
      return tex
    },
    get count() {
      return count
    },
    screens,
    dispose() {
      tex?.dispose()
      screens.clear()
    },
  }
}
type Photo = ReturnType<typeof photoBuffer>

function display(
  root: T.Group,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  photo: Photo,
  enabled: () => boolean,
) {
  const frame = new T.ShaderMaterial({
    uniforms: { clock: { value: 0 }, picture: { value: null }, captured: { value: false } },
    vertexShader: `varying vec2 p;
   void main(){p=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 p;
   uniform sampler2D picture;
   uniform bool captured;
   uniform float clock;
   void main(){
     vec2 uv=p;
     vec3 shade=mix(vec3(1.,.345,.10),vec3(.037,.129,.19),smoothstep(.15,.98,p.y));
     float disc=distance((p-vec2(.65,.53))*vec2(1.777,1.),vec2(0.));
     shade+=vec3(2.,.93,.35)*(1.-smoothstep(.131,.134,disc));
     for(int i=0;i<4;i++){
       float k=float(i);
       float u=p.x*3.1+k*.7+clock*(.056+.012*k);
       float y=.435-.076*k+.081*sin(u*2.)+.057*cos(u*3.3)+.014*sin(u*10.);
       shade=mix(shade,mix(vec3(.33,.077,.034),vec3(.012,.029,.035),k*.31),1.-smoothstep(y,y+.003,p.y));
     }
     if(captured)shade=texture2D(picture,uv).rgb;
     gl_FragColor=vec4(shade,1.);
     #include <tonemapping_fragment>
     #include <colorspace_fragment>
   }`,
  })
  const screen = plane(root, w, h, x, y, z, frame)
  const refresh = () => {
    frame.uniforms.captured.value = photo.count > 0
    frame.uniforms.picture.value = photo.texture ?? null
  }
  photo.screens.add(refresh)
  refresh()
  return (time: number) => {
    screen.visible = enabled()
    if (screen.visible) frame.uniforms.clock.value = time
  }
}

export function cameraScreen(root: T.Group, p: Loose, s: Thing, photo: Photo) {
  const [w, h, d] = p.size
  return display(
    root,
    0.603 * w,
    0.553 * h,
    0,
    -0.07 * h,
    0.505 * d + 0.00165,
    photo,
    () => s.powered && photo.count > 0,
  )
}

function deviceLight(root: T.Group, x: number, y: number, z: number, r: number, s: Station) {
  const indicator = new T.Mesh(new T.SphereGeometry(r, 12, 8), new T.MeshBasicMaterial())
  indicator.position.set(x, y, z)
  root.add(indicator)
  return () => indicator.material.color.setHex(s.active ? 0x61e1c4 : 0xcf673f)
}

// Reuse the same envelope as the picking and movement solver. No extra
// point lights are allocated for display indicators or the print head.
function appliance(root: T.Group, s: Station) {
  const [w, h, d] = s.o.size
  const kit = parts(root, 0.44, 0.28)
  const finish = s.o.color ?? '#414646'
  if (s.kind === 'coffee') {
    kit.box(0, 0.5 * h, -0.188 * d, w * 0.97, h * 0.983, d * 0.588, finish, 0.025)
    kit.box(0, 0.805 * h, 0, w, h * 0.36, d, finish, 0.025)
    kit.box(0, 0.069 * h, 0, w, h * 0.133, d, finish, 0.016)
    for (let i = 0; i < 11; i++)
      kit.box((i - 5) * w * 0.078, h * 0.14, d * 0.31, w * 0.05, h * 0.008, d * 0.28, chrome)
    kit.cylinder(0, 0.597 * h, 0.318 * d, w * 0.183, 0.082 * h, chrome, 0.93)
    for (const side of [-1, 1])
      kit.cylinder(side * w * 0.082, 0.525 * h, 0.318 * d, w * 0.029, 0.093 * h, brass, 1.14)
    kit.box(0, 0.838 * h, 0.492 * d, w * 0.62, h * 0.145, d * 0.038, ink, 0.01)
    kit.finish()
    const light = deviceLight(root, -0.212 * w, 0.84 * h, 0.51 * d, 0.02 * w, s)
    const level = plane(
      root,
      w * 0.298,
      h * 0.014,
      0,
      0.84 * h,
      0.512 * d,
      new T.MeshBasicMaterial({ color: '#dbc078' }),
    )
    return (time: number) => {
      light()
      level.visible = s.active
      level.scale.x = 0.64 + 0.32 * Math.sin(time * 0.93)
    }
  }
  if (s.kind === 'printer') {
    for (const side of [-1, 1])
      for (const end of [-1, 1]) {
        kit.box(0.453 * w * side, 0.5 * h, 0.442 * d * end, w * 0.067, h * 0.91, d * 0.057, finish, 0.003)
      }
    kit.box(0, 0.081 * h, 0, w, h * 0.162, d, finish, 0.015)
    kit.box(0, 0.946 * h, 0, w, h * 0.108, d, finish, 0.015)
    kit.box(0, 0.179 * h, 0, w * 0.765, h * 0.034, d * 0.76, chrome, 0.004)
    kit.box(0, 0.077 * h, 0.495 * d, w * 0.43, h * 0.083, 0.032 * d, ink, 0.004)
    kit.finish()
    const light = deviceLight(root, 0.146 * w, 0.075 * h, 0.511 * d, 0.011 * w, s)
    const head = new T.Group()
    root.add(head)
    const tool = parts(head)
    tool.box(0, 0.057 * h, 0, 0.178 * w, h * 0.095, d * 0.116, ink, 0.008)
    tool.cylinder(0, 0.013 * h, 0, 0.019 * w, 0.027 * h, brass, 1.45)
    tool.finish()
    const rails = parts(root)
    rails.box(0, 0, 0, 0.94 * w, h * 0.024, 0.022 * d, chrome)
    const rail = rails.finish()!
    const sample = new T.Mesh(
      new T.CylinderGeometry(0.124 * w, 0.099 * w, 1, 7),
      new T.MeshStandardMaterial({ color: '#bb6343', roughness: 0.65 }),
    )
    root.add(sample)
    return (time: number) => {
      light()
      const progress = s.progress
      sample.visible = progress > 0
      sample.scale.y = Math.max(0.0001, 0.538 * h * progress)
      sample.position.y = 0.196 * h + sample.scale.y * 0.5
      if (s.active) {
        head.position.set(
          0.103 * w * Math.sin(time * 5),
          0.197 * h + sample.scale.y,
          0.103 * w * Math.cos(time * 5),
        )
      } else head.position.set(0.339 * w, 0.76 * h, 0)
      rail.position.set(0, head.position.y + 0.053 * h, head.position.z - 0.074 * d)
    }
  }
  if (s.kind === 'speaker') {
    kit.box(0, 0.5 * h, 0, w * 0.96, h, d * 0.9, s.o.color ?? wood, 0.008)
    kit.box(0, 0.5 * h, 0.442 * d, w * 0.921, h * 0.973, d * 0.043, ink, 0.008)
    kit.finish()
    const light = deviceLight(root, 0, h * 0.092, d * 0.469, w * 0.013, s)
    const drivers = [0.373, 0.732].map((k, i) => {
      const r = (i ? 0.235 : 0.353) * Math.min(w, h * 0.55)
      const driver = new T.Mesh(
        new T.CylinderGeometry(0.88 * r, r, 0.047 * d, 40),
        new T.MeshStandardMaterial({ color: i ? brass : '#56504d', roughness: 0.58 }),
      )
      driver.position.set(0, k * h, d * 0.465)
      driver.rotation.x = Math.PI * 0.5
      root.add(driver)
      const dome = new T.Mesh(
        new T.SphereGeometry(r * 0.43, 20, 12),
        new T.MeshStandardMaterial({ color: ink }),
      )
      dome.scale.y = (d * 0.052) / r
      driver.add(dome)
      return driver
    })
    return (time: number) => {
      light()
      for (const [i, n] of drivers.entries())
        n.position.z = d * (0.465 + (s.active ? 0.012 * Math.sin((i + 1) * time * 66) : 0))
    }
  }
  if (s.kind === 'fan') {
    const r = Math.min(w * 0.48, h * 0.34)
    kit.cylinder(0, h * 0.023, 0, 0.41 * Math.min(w, d), 0.046 * h, finish, 0.89)
    kit.cylinder(0, h * 0.332, -d * 0.13, w * 0.036, 0.627 * h, chrome)
    kit.cylinder(0, h * 0.198, -d * 0.13, w * 0.057, 0.365 * h, finish)
    kit.finish()
    const rotor = new T.Group()
    rotor.position.y = h - r
    root.add(rotor)
    const rim = new T.Mesh(
      new T.TorusGeometry(r * 0.986, r * 0.014, 8, 56),
      new T.MeshStandardMaterial({ color: finish }),
    )
    rim.position.y = h - r
    root.add(rim)
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5
      const blade = new T.Mesh(
        new T.SphereGeometry(1, 14, 9),
        new T.MeshStandardMaterial({ color: s.o.color ?? cream }),
      )
      blade.scale.set(0.49 * r, 0.18 * r, 0.052 * r)
      blade.rotation.set(0.45, 0, a, 'ZXY')
      blade.position.set(0.467 * r * Math.cos(a), 0.467 * r * Math.sin(a), 0)
      rotor.add(blade)
    }
    const hub = new T.Mesh(new T.SphereGeometry(r * 0.187, 18, 12), rim.material)
    rotor.add(hub)
    let last = 0,
      speed = 0
    return (time: number) => {
      const dt = Math.max(0, Math.min(0.1, time - last))
      last = time
      speed = T.MathUtils.damp(speed, s.active ? 8 : 0, 2.1, dt)
      rotor.rotation.z += dt * speed
    }
  }
  if (s.kind === 'lift' || s.kind === 'panel') {
    kit.box(0, 0.5 * h, -d * 0.059, w, h, d * 0.87, finish, 0.015)
    kit.box(0, 0.5 * h, 0.388 * d, w * 0.92, h * 0.95, d * 0.079, ink, 0.015)
    kit.finish()
    const light = deviceLight(root, 0, h * 0.38, d * 0.435, 0.11 * Math.min(w, h, d * 1.6), s)
    const panel = plane(
      root,
      0.69 * w,
      0.162 * h,
      0,
      0.797 * h,
      0.438 * d,
      new T.MeshBasicMaterial({ color: '#f9ba6e' }),
    )
    return () => {
      light()
      panel.visible = s.active
    }
  }
}

export function equipment(root: T.Group, s: Station, photo: Photo) {
  // The fallback collision envelope shares its geometry with the scene.
  // Leave it mounted but invisible so the owner can still release its resources.
  for (const child of root.children) child.visible = false
  root.userData.loftId = s.o.id
  if (s.kind === 'fridge') return coldStore(root, s)
  const machine = appliance(root, s)
  if (machine) return machine
  const [w, h, d] = s.o.size
  const kit = parts(root)
  const [screenW, screenH, atY] =
    s.kind === 'tv' ? [w * 0.932, h * 0.62, h * 0.675] : [w * 0.89, h * 0.71, h * 0.555]
  const z = d * 0.09
  const timber = s.o.color ?? wood
  if (s.kind === 'tv') {
    kit.box(0, h * 0.137, 0, w, h * 0.221, d, timber, 0.015)
    kit.box(0, h * 0.027, 0, w * 0.89, h * 0.05, d * 0.76, ink, 0.008)
    for (let i = 0; i < 4; i++) {
      kit.box(
        w * (i - 1.5) * 0.248,
        h * 0.136,
        d * 0.506,
        w * 0.245,
        h * 0.196,
        d * 0.026,
        i % 2 ? '#875637' : '#885b39',
        0.005,
      )
      kit.box(w * (i - 1.5) * 0.248, h * 0.181, d * 0.524, w * 0.048, h * 0.007, d * 0.026, brass, 0.002)
    }
    for (const side of [-1, 1])
      kit.box(w * 0.291 * side, h * 0.31, 0, w * 0.018, h * 0.14, d * 0.31, ink, 0.008)
  } else kit.box(0, 0.1 * h, 0, w * 0.42, h * 0.2, d * 0.95, ink, 0.01)
  kit.box(0, atY, 0, screenW + w * 0.016, screenH + h * 0.02, d * 0.17, ink, 0.008)
  kit.box(0, atY, 0, screenW + w * 0.013, screenH + h * 0.013, d * 0.173, '#0e1617')
  kit.box(0, atY - screenH * 0.5 - h * 0.006, z, w * 0.032, h * 0.005, 0.008, chrome)
  kit.finish()
  const panel = display(root, screenW, screenH, 0, atY, z, photo, () => s.active)
  const lamp = new T.MeshBasicMaterial({ color: '#d96c45' })
  plane(root, w * 0.004, h * 0.003, w * 0.426, atY - screenH * 0.5 - h * 0.005, z, lamp)
  return (time: number) => {
    panel(time)
    lamp.color.setHex(s.active ? 0x61dcc4 : 0xd96c45)
  }
}

export function bookPages(t: Thing) {
  const pages = (
    t.text.trim() ||
    'Тени листьев медленно скользят по стене. Чай ещё тёплый, на столе лежит камера.\nГород ещё спит. Если сделать кадр сейчас, в стекле останутся и облака, и горящий торшер.\nВечером я включу экран, и в комнате снова наступит утро.'
  )
    .split('\n')
    .flatMap((line) => line.match(/.{1,205}(?:\s|$)|.{1,205}/gu) ?? [])
  return pages.length ? pages : ['…']
}

export function book(root: T.Group, p: Loose, t: Thing) {
  if (typeof document === 'undefined') return
  const page = document.createElement('canvas')
  page.width = 640
  page.height = 840
  const canvas = page.getContext('2d')
  if (!canvas) return
  const texture = new T.CanvasTexture(page)
  texture.colorSpace = T.SRGBColorSpace
  texture.anisotropy = 4
  const [w, h, d] = p.size
  const leaf = plane(
    root,
    0.94 * w,
    0.962 * d,
    0,
    h * 0.502 + 0.0015,
    0,
    new T.MeshStandardMaterial({ map: texture, roughness: 0.89 }),
  )
  leaf.rotation.x = -Math.PI * 0.5
  let current = -1
  const pages = bookPages(t)
  return () => {
    leaf.visible = t.page > 0
    if (current === t.page || !leaf.visible) return
    current = t.page
    canvas.fillStyle = '#efe4c8'
    canvas.fillRect(0, 0, page.width, page.height)
    canvas.fillStyle = '#81512c'
    canvas.fillRect(55, 74, 3, 118)
    canvas.font = '21px sans-serif'
    canvas.fillText('RESIDENCE    /    0' + current, 77, 104)
    canvas.font = 'italic 49px Georgia, serif'
    canvas.fillText('О свете', 74, 175)
    canvas.fillStyle = '#30251d'
    canvas.font = '36px Georgia, serif'
    let line = '',
      y = 293
    for (const word of pages[(current - 1) % pages.length].split(/\s+/)) {
      if (canvas.measureText(line + word).width > 510) {
        canvas.fillText(line, 61, y, 530)
        y += 49
        line = ''
      }
      line += word + ' '
    }
    canvas.fillText(line, 61, y, 530)
    canvas.font = '28px Georgia, serif'
    canvas.fillText(String(current), 297, 771)
    texture.needsUpdate = true
  }
}

export function candle(root: T.Group, p: Loose, t: Thing) {
  for (const child of root.children) child.visible = false
  const [w, h, d] = p.size,
    r = Math.min(w, d) * 0.476
  const cup = parts(root, 0.61, 0.09)
  cup.cylinder(0, -0.085 * h, 0, r, 0.818 * h, '#a06945', 0.98)
  cup.cylinder(0, -0.2 * h, 0, r * 1.006, 0.015 * h, brass)
  cup.cylinder(0, 0.328 * h, 0, r * 0.91, 0.015 * h, p.color ?? cream)
  cup.cylinder(0, 0.395 * h, 0, 0.0013, 0.123 * h, ink)
  cup.finish()
  const flame = new T.Mesh(
    new T.SphereGeometry(1, 12, 9),
    new T.MeshBasicMaterial({ color: new T.Color(3.2, 1.35, 0.27) }),
  )
  flame.position.set(0, h * 0.5, 0)
  const halo = new T.Mesh(
    new T.SphereGeometry(1, 12, 9),
    new T.MeshBasicMaterial({
      color: '#ff8425',
      transparent: true,
      opacity: 0.23,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  flame.add(halo)
  halo.scale.setScalar(1.94)
  root.add(flame)
  const wax = new T.Mesh(
    new T.CircleGeometry(r * 0.855, 30),
    new T.MeshBasicMaterial({ color: '#ffbc62', transparent: true, opacity: 0.58, depthWrite: false }),
  )
  wax.position.y = 0.341 * h
  wax.rotation.x = -Math.PI * 0.5
  root.add(wax)
  return (time: number) => {
    flame.visible = wax.visible = t.lit && t.wax > 0
    if (!flame.visible) return
    flame.scale.set(
      r * 0.146,
      h * (0.139 + 0.027 * Math.sin(time * 28) + 0.021 * Math.sin(time * 43)),
      r * 0.146,
    )
    flame.rotation.z = Math.sin(time * 9) * 0.13 + Math.cos(time * 21) * 0.065
    wax.material.opacity = 0.55 + 0.023 * Math.sin(time * 34)
  }
}

export function shards(root: T.Group, p: Loose) {
  for (const child of root.children) child.visible = false
  const fragments = new T.Group()
  fragments.name = 'fragments'
  root.add(fragments)
  const radius = Math.min(0.132, Math.max(p.size[0], p.size[2]) * 0.81)
  const n = 15
  const geo = new T.TetrahedronGeometry(1)
  const mat = new T.MeshStandardMaterial({ color: p.color ?? cream, metalness: 0.18, roughness: 0.41 })
  const scatter = new T.InstancedMesh(geo, mat, n)
  scatter.frustumCulled = false
  fragments.add(scatter)
  const pivot = new T.Object3D()
  let age = 0,
    settled = false
  return (dt: number, animate: boolean) => {
    if (settled) return
    if (!animate) age = 1
    age = Math.min(1, age + dt * 1.9)
    settled = age >= 1
    const spread = 1 - (1 - age) ** 2
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996,
        dist = spread * radius * (0.21 + 0.047 * i)
      pivot.position.set(
        Math.sin(a) * dist,
        0.004 + 0.061 * Math.sin(Math.PI * age) * Math.abs(Math.cos(i)),
        Math.cos(a) * dist,
      )
      pivot.scale.set(radius * (0.063 + 0.009 * i), 0.004 + 0.0003 * i, radius * 0.14)
      pivot.rotation.set(0.05 * Math.cos(i), a + age * 0.63, 0.264 * Math.sin(i) + Math.PI * 2 * age)
      pivot.updateMatrix()
      scatter.setMatrixAt(i, pivot.matrix)
    }
    scatter.instanceMatrix.needsUpdate = true
  }
}
