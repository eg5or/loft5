import * as T from 'three'

// Adapted from the workshop's volume, slosh and outlet solvers. Coordinates in
// metres, capacity in ml. A bottle and a mug have different lip radii.
const { max, min, sqrt, acos, abs, atan2, PI } = Math
const pi = PI
const { clamp, smoothstep } = T.MathUtils
// Radii and heights in metres. The same volume integral drives the visible
// meniscus, the liquid trapped below the outlet, and the head at the lip.
export function liquidSection(profile: number[][]) {
  const bottom = profile[0][1],
    top = profile[profile.length - 1][1]
  // Integrate circular segments instead of assuming constant neck radius.
  const slices = 54
  const radii = new Float32Array(slices),
    ys = new Float32Array(slices)
  let volume = 0
  for (let i = 0, j = 1; i < slices; i++) {
    const h = bottom + ((top - bottom) * (i + 0.5)) / slices
    while (j < profile.length - 1 && profile[j][1] < h) j++
    const [r0, y0] = profile[j - 1],
      [r1, y1] = profile[j]
    ys[i] = h
    radii[i] = r0 + ((r1 - r0) * (h - y0)) / (y1 - y0)
    volume += radii[i] ** 2
  }
  function fraction(nx: number, ny: number, d: number) {
    let vol = 0
    for (let i = 0; i < slices; i++) {
      const r = radii[i]
      const dist = d - ny * ys[i]
      const spacing = (abs(ny) * (top - bottom)) / slices
      // Resolve fractions of an axial slice at small tilt angles.
      if (nx * r < spacing * 0.5) {
        vol += r * r * clamp(0.5 + dist / spacing, 0, 1)
        continue
      }
      const f = dist / max(0.000001, nx * r)
      if (f >= 1) vol += r * r
      else if (f > -1) vol += (r * r * (acos(-f) + f * sqrt(1 - f * f))) / pi
    }
    return vol / volume
  }
  function height(nx: number, ny: number, amount: number) {
    let a = Infinity,
      b = -Infinity
    for (const [r, y] of profile) {
      a = min(a, ny * y - nx * r)
      b = max(b, ny * y + nx * r)
    }
    for (let k = 0; k < 14; k++) {
      const mid = (a + b) * 0.5
      if (fraction(nx, ny, mid) < amount) a = mid
      else b = mid
    }
    return (a + b) / 2
  }
  return { fraction, height, capacity: (volume * pi * (top - bottom) * 1e6) / slices }
}

const waterColour = new T.Color(0xd1e8f4)

// Plane through a vessel of revolution. The shell is clipped against the same
// plane as the free surface, including when a bottle is tipped neck down.
// A height scale alone makes a liquid stick to the tilted walls.
export function liquid(profile: number[][], env?: T.Texture) {
  const bottom = profile[0][1],
    top = profile[profile.length - 1][1]
  const low = new T.Vector3(),
    localUp = new T.Vector3(0, 1, 0),
    q = new T.Quaternion()
  const plane = new T.Vector3(0, 1, 0)
  const shell = new T.LatheGeometry(
    [[0, bottom], ...profile, [0, top]].map(([r, y]) => new T.Vector2(r, y)),
    32,
  )
  // 24 axial slices per segment suffice to represent the elliptical section.
  const budget = (profile.length - 1) * 24 * 6
  const count = shell.index!.count
  const v = shell.attributes.position.count
  const pos = new T.BufferAttribute(new Float32Array((v + budget) * 3), 3)
  const nor = new T.BufferAttribute(new Float32Array((v + budget) * 3), 3)
  const index = new T.BufferAttribute(new Uint16Array(count + budget), 1)
  pos.set(shell.attributes.position.array)
  nor.set(shell.attributes.normal.array)
  index.set(shell.index!.array)
  for (let i = 0; i < budget; i++) index.setX(count + i, v + i)
  const geom = new T.BufferGeometry()
  geom.setAttribute('position', pos)
  geom.setAttribute('normal', nor)
  geom.setIndex(index)
  pos.setUsage(T.DynamicDrawUsage)
  nor.setUsage(T.DynamicDrawUsage)
  geom.setDrawRange(0, count)
  shell.dispose()
  const m = new T.MeshStandardMaterial({
    roughness: 0.135,
    metalness: 0.115,
    envMap: env ?? null,
    envMapIntensity: 0.91,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: T.DoubleSide,
  })
  m.forceSinglePass = true
  m.customProgramCacheKey = () => 'loft5-liquid'
  m.onBeforeCompile = (shader) => {
    shader.uniforms.cutLine = { value: plane }
    shader.vertexShader =
      'varying vec3 fillPt;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfillPt=position;')
    shader.fragmentShader =
      'varying vec3 fillPt; uniform vec3 cutLine; \n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
      float level=dot(fillPt.xy,cutLine.xy)-cutLine.z;
      if(level>.000015)discard;
      diffuseColor.rgb*=1.53-.49*smoothstep(.0,.043,-level);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `// Transmitted colour at the thin edge and amber absorption in
      // the deeper column. The clear spirit keeps its cool reflections.
      float amber=smoothstep(.35,.68,diffuseColor.a);
      float cap=1.-smoothstep(.0001,.0013,-level);
      float shallow=1.-smoothstep(.002,.047,-level);
      float light=clamp(dot(outgoingLight,vec3(2.4,1.8,1.3)),0.,1.);
      vec3 tint=diffuse/max(.025,max(diffuse.r,max(diffuse.g,diffuse.b)));
      outgoingLight*=mix(vec3(1.),mix(tint,vec3(1.),.26+.23*shallow),amber);
      outgoingLight+=light*(amber*tint*(.065+.14*shallow)+vec3(.13,.095,.044)*cap);
     #include <opaque_fragment>`,
        )
  }
  const mesh = new T.Mesh(geom, m)
  mesh.name = 'Напиток'
  mesh.renderOrder = 1
  mesh.visible = false
  mesh.userData.pickThrough = true
  const section = liquidSection(profile)
  let amount = 0,
    last = -1,
    previousCos = 2
  function cut(nx: number, ny: number) {
    const d = section.height(nx, ny, amount)
    plane.set(nx, ny, d)
    let cursor = v
    const vertex = (x: number, y: number, z: number) => {
      pos.setXYZ(cursor, x, y, z)
      nor.setXYZ(cursor++, nx, ny, 0)
    }
    for (let j = 1; j < profile.length; j++) {
      const [r0, y0] = profile[j - 1],
        [r1, y1] = profile[j]
      let start = 0,
        end = 1
      // Intersect both sides of the conical frustum with the plane.
      for (const s of [-1, 1]) {
        const p = nx * r0 + s * (d - ny * y0),
          q = nx * r1 + s * (d - ny * y1)
        if (p < 0 && q < 0) {
          end = -1
          break
        }
        if (p < 0) start = max(start, p / (p - q))
        if (q < 0) end = min(end, p / (p - q))
      }
      if (end <= start) continue
      let x0 = 0,
        h0 = 0,
        z0 = 0
      for (let i = 0; i <= 24; i++) {
        const t = start + (end - start) * (0.5 - 0.5 * Math.cos((pi * i) / 24))
        const h = y0 + (y1 - y0) * t
        const x = (d - ny * h) / nx,
          r = r0 + (r1 - r0) * t
        const z = sqrt(max(0, r * r - x * x))
        if (i) {
          vertex(x0, h0, -z0)
          vertex(x, h, -z)
          vertex(x, h, z)
          vertex(x0, h0, -z0)
          vertex(x, h, z)
          vertex(x0, h0, z0)
        }
        x0 = x
        h0 = h
        z0 = z
      }
    }
    geom.setDrawRange(0, count + cursor - v)
    for (const attr of [pos, nor]) {
      attr.clearUpdateRanges()
      attr.addUpdateRange(v * 3, (cursor - v) * 3)
      attr.needsUpdate = true
    }
  }
  // The local normal trails a quick wrist movement and settles with damping.
  const velocity = new T.Vector3(),
    prior = new T.Quaternion(),
    previous = new T.Vector3(),
    speed = new T.Vector3(),
    movement = new T.Vector3(),
    acceleration = new T.Vector3(),
    filtered = new T.Vector3()
  let previousSine = -1
  let ready = false,
    previousDt = 0
  function step(parent: T.Group, dt: number, reduced = false) {
    if (!mesh.visible) return
    parent.getWorldQuaternion(q)
    movement.setFromMatrixPosition(parent.matrixWorld).sub(previous)
    const reset = !ready || reduced || dt > 0.14 || dt < 0.0001 || movement.lengthSq() > 0.32 ** 2
    if (
      !reset &&
      movement.lengthSq() < 1e-16 &&
      speed.lengthSq() < 1e-14 &&
      filtered.lengthSq() < 1e-8 &&
      q.equals(prior) &&
      velocity.lengthSq() < 1e-8 &&
      last === amount
    ) {
      previousDt = dt
      return
    }
    prior.copy(q)
    previous.setFromMatrixPosition(parent.matrixWorld)
    if (reset) {
      speed.setScalar(0)
      filtered.setScalar(0)
      previousDt = 0
    } else {
      // The free surface is perpendicular to effective gravity. Differentiate
      // world motion at the midpoint between frames, including a sudden stop.
      // Ignore the first sample after a teleport or a suspended tab.
      movement.multiplyScalar(1 / dt)
      if (previousDt) {
        acceleration.subVectors(movement, speed).multiplyScalar(2 / (dt + previousDt))
        acceleration.y = 0
        // Filter the impulse before limiting its effect. Limiting the
        // raw sample first makes the same stop much weaker at high FPS.
        filtered.lerp(acceleration, 1 - Math.exp(-19 * dt)).clampLength(0, 18)
      }
      speed.copy(movement)
      previousDt = dt
    }
    low.copy(filtered).clampLength(0, 5.8)
    low.y = 9.81
    low.normalize().applyQuaternion(q.invert())
    if (reset) {
      localUp.copy(low)
      velocity.setScalar(0)
      ready = true
    } else {
      const steps = Math.ceil(dt / 0.012),
        h = dt / steps
      for (let k = 0; k < steps; k++) {
        velocity
          .addScaledVector(low, h * 235)
          .addScaledVector(localUp, -h * 235)
          .multiplyScalar(Math.exp(-14 * h))
        localUp.addScaledVector(velocity, h)
      }
    }
    const n = low.copy(localUp).normalize()
    mesh.rotation.y = -atan2(n.z, n.x)
    const ny = clamp(n.y, -0.99999997, 0.99999997)
    // Near level, the cosine barely moves while a visible ripple
    // remains. Include the sine so the last shallow wave settles too.
    const nx = sqrt(1 - ny * ny)
    if (
      abs(ny - previousCos) > 0.00008 ||
      abs(nx - previousSine) > 0.0005 ||
      last !== amount ||
      (reset && ny !== previousCos)
    ) {
      cut(nx, ny)
      previousSine = nx
      previousCos = ny
      last = amount
    }
  }
  return {
    mesh,
    step,
    section,
    normal: localUp,
    // Intersection of the current free surface with the upright vessel axis.
    get axisLevel() {
      return plane.y > 0 ? plane.z / plane.y : 0
    },
    get fraction() {
      return amount
    },
    set(value: number, color: number, clear: boolean, water = 0) {
      amount = clamp(value, 0, 0.996)
      mesh.visible = amount > 0.001
      m.color.setHex(color).lerp(waterColour, water)
      m.opacity = T.MathUtils.lerp(clear ? 0.31 : 0.79, 0.285, water)
      if (!mesh.visible) ready = false
    },
  }
}

// Integrate only the volume above the lowest point of the *opening*.
// The narrow mouth of a bottle also traps a wedge of liquid on its side.
export function outflow(port: { x: number; z: number; y: number; narrow: boolean }) {
  const normal = new T.Vector3(),
    radial = new T.Vector3(),
    local = new T.Vector3()
  const origin = new T.Vector3(),
    velocity = new T.Vector3(),
    carry = new T.Vector3()
  const inverse = new T.Quaternion(),
    orientation = new T.Quaternion(),
    previous = new T.Matrix4()
  const jet = { origin, velocity, rate: 0, volume: 0 }
  let last: T.Group | undefined,
    time = 0
  function reset() {
    last = undefined
    time = 0
  }
  function step(
    dt: number,
    object: T.Group,
    ml: number,
    section: ReturnType<typeof liquidSection>,
    fraction: number,
    up?: T.Vector3,
  ) {
    if (!(dt > 0 && dt <= 0.14 && ml > 0 && fraction > 0)) {
      reset()
      return
    }
    object.getWorldQuaternion(orientation)
    if (up && up.lengthSq() > 0.001) normal.copy(up).normalize()
    else normal.set(0, 1, 0).applyQuaternion(inverse.copy(orientation).invert())
    const ax = normal.x * port.x,
      az = normal.z * port.z
    const extent = Math.hypot(ax, az)
    const sine = Math.hypot(normal.x, normal.z),
      cosine = normal.y
    const lip = port.y * cosine - extent
    const fractionBelow = section.fraction(sine, cosine, lip)
    const excess = ml * max(0, 1 - fractionBelow / fraction)
    const track = last === object
    last = object
    if (!track) time = 0
    if (excess < 0.00001) {
      time = 0
      previous.copy(object.matrixWorld)
      return
    }
    const head = max(0, section.height(sine, cosine, fraction) - lip)
    // Flow over a free lip grows as head^(3/2). At a small orifice,
    // integrate the wetted segment and leave room for incoming air.
    const breadth = max(0.00001, 2 * extent)
    const wet = clamp(head / breadth, 0, 1)
    const submerged = 2 * wet - 1
    const arc = (Math.acos(-submerged) + submerged * sqrt(max(0, 1 - submerged * submerged))) / PI
    const velocityHead = max(0.00015, head - min(head * 0.42, extent))
    const speed = sqrt(2 * 9.81 * velocityHead)
    const wetWidth = 2 * port.x * sqrt(max(0, 1 - Math.min(0, submerged) ** 2))
    const vent = smoothstep(wet, 0.62, 0.97)
    const glug = 1 - vent * (0.33 + 0.31 * Math.sin(time * 29 + 0.32 * Math.sin(11 * time)))
    const q = port.narrow
      ? 0.57 * PI * port.x * port.z * arc * speed * glug
      : 0.41 * wetWidth * head * sqrt(2 * 9.81 * head)
    const maxRate = port.narrow ? 170 : 310
    // Break the final film into drops. Do not lose liquid below the lip.
    const flow = clamp(q * 1e6, cosine < -0.15 ? 6 : 1.6, maxRate)
    const drained = min(flow * dt, excess)
    if (drained < 0.00001) {
      previous.copy(object.matrixWorld)
      return
    }
    time += dt
    const dx = extent > 1e-6 ? -ax / extent : 0
    const dz = extent > 1e-6 ? -az / extent : 0
    // As the mouth faces the floor the stream moves towards its centre.
    const inward = port.narrow ? 1 - 0.86 * wet : 1 - smoothstep(-cosine, 0.55, 0.99) * 0.92
    local.set(port.x * dx * inward, port.y + 0.00035, port.z * dz * inward)
    origin.copy(local).applyMatrix4(object.matrixWorld)
    if (track)
      carry
        .copy(local)
        .applyMatrix4(previous)
        .sub(origin)
        .multiplyScalar(-1 / dt)
        .clampLength(0, 1.35)
    else carry.setScalar(0)
    previous.copy(object.matrixWorld)
    // A narrow outlet sends liquid along the neck. At a tumbler's edge
    // follow the horizontal tangent and let gravity bend the free jet.
    radial.set(dx, 0, dz)
    const axial = port.narrow ? 1 : clamp(sine + 0.08, 0.12, 1)
    const outward = port.narrow ? 0.32 * max(0, cosine) + 0.07 * sine : max(0, cosine) + 0.09 * sine
    velocity
      .copy(radial)
      .multiplyScalar(outward)
      .setY(axial)
      .normalize()
      .applyQuaternion(orientation)
      .multiplyScalar(clamp(speed * (port.narrow ? 0.65 : 0.79), 0.09, 1.25))
      .add(carry)
    jet.volume = drained
    jet.rate = drained / dt
    return jet
  }
  return { step, reset }
}
