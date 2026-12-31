import * as T from 'three'

const { clamp, smoothstep } = T.MathUtils
const { sin, cos } = Math
const tau = Math.PI * 2,
  gravity = 9.81
const sides = 8,
  maxSamples = 144,
  interval = 1 / 76

// A parcel carries a snapshot of its mixture. The source may have
// emptied or moved before this part of the jet reaches a second rim.
export type ReceivePour = (
  p: T.Vector3,
  v: T.Vector3,
  dt: number,
  floor: number,
  ml: number,
  tint: T.Color,
  clear: boolean,
) => number

function parcel() {
  return {
    p: new T.Vector3(),
    v: new T.Vector3(),
    tint: new T.Color(),
    clear: false,
    age: 0,
    breakup: 0,
    phase: 0,
    burst: 0,
    receive: undefined as ReceivePour | undefined,
    ml: 0,
    floor: 0,
    splash: false,
    radius: 0,
  }
}
type Parcel = ReturnType<typeof parcel>

function setup(scene: T.Scene, mesh: T.Mesh, name: string) {
  mesh.name = name
  mesh.visible = false
  mesh.frustumCulled = false
  mesh.renderOrder = 3
  mesh.userData.pickThrough = true
  mesh.userData.moving = true
  scene.add(mesh)
}

// A wet patch grows by deposited volume. Clip individual spokes at shelf
// edges so the stain doesn't hang in space beyond the surface of the table.
function wetPatches(scene: T.Scene, support: (x: number, y: number, z: number) => number, reduced: boolean) {
  const count = 36,
    spokes = 12,
    span = 0.172
  const patches = Array.from({ length: count }, () => ({
    origin: new T.Vector3(),
    ml: 0,
    first: 0,
    serial: 0,
    melting: false,
    since: 0,
    color: new T.Color(),
    clear: false,
    floor: 0,
    spoke: spokes,
    probe: span,
  }))
  const positions = new T.BufferAttribute(new Float32Array(count * (spokes + 1) * 3), 3)
  const shape = new T.BufferAttribute(new Float32Array(count * (spokes + 1) * 2), 2)
  const info = new T.BufferAttribute(new Float32Array(count * (spokes + 1) * 4), 4)
  const shade = new T.BufferAttribute(new Float32Array(count * (spokes + 1) * 3), 3)
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', positions)
  geo.setAttribute('coord', shape)
  geo.setAttribute('data', info)
  geo.setAttribute('tint', shade)
  const faces: number[] = []
  for (let i = 0; i < count; i++) {
    const start = i * (spokes + 1)
    for (let k = 0; k < spokes; k++) faces.push(start, start + 1 + ((k + 1) % spokes), start + k + 1)
  }
  geo.setIndex(faces)
  const time = { value: 0 },
    light = { value: 1 }
  const ink = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { clock: time, brightness: light },
    vertexShader: `
      attribute vec2 coord;
      attribute vec4 data;
      attribute vec3 tint;
      varying vec2 uvMark;
      varying vec3 hue, world;
      varying vec4 wet;
      void main(){
        uvMark=coord; wet=data; hue=tint;
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: `
      uniform float clock, brightness;
      varying vec2 uvMark;
      varying vec3 hue,world;
      varying vec4 wet;
      void main(){
        float age=clock-wet.x;
        float swell=mix(.66,1.,smoothstep(0.,.37,clock-wet.w));
        float r=length(uvMark);
        float a=atan(uvMark.y,uvMark.x+.000001);
        float b=.87+.054*sin(3.*a+wet.z)+.037*sin(5.*a-1.)+.022*cos(13.*a+wet.z);
        if(wet.y<=0.)discard;
        float fade=1.-smoothstep(17.,world.y<.055 ? 260. : 83.,age);
        float d=r/(swell*wet.y)-b;
        float aa=max(.004,.56*fwidth(d));
        float cover=1.-smoothstep(-aa,aa,d);
        if(cover<.002||fade<=0.)discard;
        float rim=smoothstep(-.072-aa,-aa,d);
        float ring=sin(390.*r-26.*age)*exp(-6.*age)*step(0.,wet.w);
        vec3 eye=normalize(cameraPosition-world);
        vec2 grad=uvMark/max(.0001,r);
        float incidence=dot(normalize(eye.xz+.0001),grad);
        float sheen=pow(1.-clamp(eye.y,0.,1.),3.);
        vec3 sky=mix(vec3(.21,.41,.83),vec3(1.,.51,.19),.5+.5*eye.x);
        vec3 colour=.22*hue+sky*(.4*sheen+.026*ring+.72*rim*pow(max(0.,incidence),5.));
        gl_FragColor=vec4(colour*(.19+.81*brightness),cover*fade*(.38+.2*rim));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.Mesh(geo, ink)
  setup(scene, mesh, 'Wet splash')
  let serial = 0
  let cursor = 0,
    used = 0,
    last = -Infinity
  function lifetime(floor: number) {
    return floor < 0.054 ? 260 : 83
  }
  function land(drop: Pick<Parcel, 'p' | 'floor' | 'ml' | 'tint' | 'clear'>, melting = false, age = 0) {
    if (!(drop.ml > 0)) return
    const { p, floor, ml } = drop
    const y = floor + (floor < 0.002 ? 0.0032 : 0.0008)
    let id = -1
    for (let i = 0; i < count; i++) {
      const a = patches[i]
      if (
        a.ml > 0 &&
        time.value - a.since < lifetime(a.floor) &&
        Math.abs(a.origin.y - y) < 0.002 &&
        Math.hypot(p.x - a.origin.x, p.z - a.origin.z) < Math.min(0.102, 0.025 + 0.006 * Math.sqrt(a.ml))
      ) {
        id = i
        break
      }
    }
    const fresh = id === -1
    if (fresh) {
      id = cursor
      cursor = (cursor + 1) % count
    }
    const a = patches[id],
      start = id * (spokes + 1)
    if (fresh) {
      used = Math.min(count, used + 1)
      geo.setDrawRange(0, used * spokes * 3)
      a.ml = 0
      a.origin.set(p.x, y, p.z)
      a.color.copy(drop.tint)
      a.serial = ++serial
      a.first = time.value - age
      a.floor = floor
      a.spoke = 0
      a.probe = span
      positions.setXYZ(start, p.x, y, p.z)
      for (let j = 0; j < spokes; j++) {
        const angle = (j * tau) / spokes
        const dx = cos(angle),
          dz = sin(angle)
        const lo = 0.006
        positions.setXYZ(start + 1 + j, p.x + lo * dx, y, p.z + lo * dz)
        shape.setXY(start + 1 + j, lo * dx, lo * dz)
      }
      positions.needsUpdate = shape.needsUpdate = true
    }
    // Do not repeatedly dispatch to a solid ice cube. A pour on this
    // spot or the last release of meltwater makes it accessible again.
    if (!fresh && !melting && (a.melting || time.value - a.since > 1)) a.serial = ++serial
    a.melting = melting && (fresh || a.melting)
    a.color.lerp(drop.tint, ml / (a.ml + ml))
    if (time.value - a.since > 16) a.ml *= 1 - smoothstep(time.value - a.since, 17, lifetime(a.floor))
    a.ml += ml
    a.clear = (fresh || a.clear) && drop.clear
    last = a.since = time.value - age
    const radius = Math.min(0.158, 0.006 + 0.011 * Math.sqrt(a.ml))
    for (let i = start; i <= start + spokes; i++) {
      info.setXYZW(i, last, radius, id * 2.7, reduced ? -1 : a.first)
      const stain = a.clear ? 0.14 : 1
      shade.setXYZ(i, a.color.r * stain, a.color.g * stain, a.color.b * stain)
    }
    info.needsUpdate = shade.needsUpdate = true
    mesh.visible = true
  }
  // Amortize edge queries across the first few frames of spreading.
  // A new puddle starts as a single splash even on a narrow shelf.
  function spread() {
    let probes = 4
    for (let i = 0; i < used; i++) {
      const a = patches[i]
      while (a.spoke < spokes) {
        if (!probes) return
        probes--
        const spoke = (a.spoke * 5) % spokes
        const dx = cos((spoke * tau) / spokes),
          dz = sin((spoke * tau) / spokes)
        const x = a.origin.x + a.probe * dx,
          z = a.origin.z + a.probe * dz
        if (Math.abs(support(x, a.floor + 0.025, z) - a.floor) > 0.003) {
          a.probe *= 0.5
          if (a.probe > 0.006) continue
        } else {
          const index = i * (spokes + 1) + spoke + 1
          positions.setXYZ(index, x, a.origin.y, z)
          shape.setXY(index, a.probe * dx, a.probe * dz)
          positions.needsUpdate = shape.needsUpdate = true
        }
        a.spoke++
        a.probe = span
      }
    }
  }
  function resize(i: number, ml: number) {
    const radius = ml > 0 ? Math.min(0.158, 0.006 + 0.011 * Math.sqrt(ml)) : 0
    const start = i * (spokes + 1)
    for (let k = start; k <= start + spokes; k++) info.setY(k, radius)
    info.needsUpdate = true
  }
  return {
    land,
    patches,
    get now() {
      return time.value
    },
    expire(i: number) {
      patches[i].ml = 0
      resize(i, 0)
    },
    get revision() {
      return serial
    },
    // Two counter-rotating cloths wick liquid while actually in contact.
    // Nearby droplets can be collected in the same pass, never from shelves.
    wipe(x: number, z: number, dt: number) {
      for (let i = 0; i < used; i++) {
        const a = patches[i]
        if (a.ml <= 0 || a.floor > 0.054) continue
        const reach = 0.217 + Math.min(0.046, 0.004 * Math.sqrt(a.ml))
        const distance = Math.hypot(a.origin.x - x, a.origin.z - z)
        if (distance >= reach) continue
        const rate = (36 + Math.min(185, a.ml * 1.35)) * clamp((reach - distance) * 14, 0.22, 1)
        a.ml = Math.max(0, a.ml - dt * rate)
        resize(i, a.ml)
      }
    },
    update(dt: number, brightness: number) {
      time.value += dt
      light.value = brightness
      mesh.visible = false
      if (last === -Infinity) return
      for (let i = 0; i < used; i++) {
        const a = patches[i]
        if (a.ml <= 0) continue
        if (time.value - a.since >= lifetime(a.floor)) a.ml = 0
        else mesh.visible = true
      }
      if (mesh.visible) spread()
      else last = -Infinity
    },
    reset() {
      for (const a of patches) a.ml = 0
      info.array.fill(0)
      info.needsUpdate = true
      used = cursor = 0
      last = -Infinity
      mesh.visible = false
    },
    dispose() {
      mesh.removeFromParent()
      geo.dispose()
      ink.dispose()
    },
  }
}

export function spillTrail(
  scene: T.Scene,
  env: T.Texture | undefined,
  reduced: boolean,
  support: (x: number, y: number, z: number) => number,
) {
  const wet = wetPatches(scene, support, reduced)
  const surface = new T.MeshStandardMaterial({
    envMap: env ?? null,
    envMapIntensity: 1.55,
    roughness: 0.117,
    metalness: 0.16,
    transparent: true,
    opacity: 0.83,
    depthWrite: false,
    side: T.DoubleSide,
  })
  surface.forceSinglePass = true
  const geometry = new T.BufferGeometry()
  const capacity = (maxSamples + 1) * sides
  const points = new T.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage)
  const normals = new T.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage)
  const triangles = new T.BufferAttribute(new Uint16Array(capacity * 6), 1).setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('position', points)
  geometry.setAttribute('normal', normals)
  geometry.setIndex(triangles)
  const jet = new T.Mesh(geometry, surface)
  const beads = new T.InstancedMesh(new T.SphereGeometry(1, 7, 5), surface, maxSamples)
  beads.instanceMatrix.setUsage(T.DynamicDrawUsage)
  setup(scene, jet, 'Falling stream')
  setup(scene, beads, 'Spill droplets')
  const free = Array.from({ length: maxSamples }, parcel)
  const flying: Parcel[] = []
  const origin = new T.Vector3(),
    velocity = new T.Vector3(),
    oldOrigin = new T.Vector3(),
    oldVelocity = new T.Vector3()
  const tint = new T.Color()
  let rate = 0,
    clear = false,
    burst = 0,
    receive: ReceivePour | undefined,
    flowing = false,
    sinceSplash = 0
  let guess = 0
  let seed = 5,
    phase = 0
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  // Predict where the parcel will cross the horizontal support. Recheck
  // if the supporting plane changed (e.g. the jet swept past a counter).
  function landing(p: T.Vector3, v: T.Vector3) {
    for (let k = 0; k < 3; k++) {
      const t = (v.y + Math.sqrt(v.y * v.y + 2 * gravity * Math.max(0, p.y - guess))) / gravity
      const surfaceY = support(p.x + t * v.x, p.y, p.z + t * v.z)
      const changed = Math.abs(surfaceY - guess) > 0.004
      // An overhang encountered after the jet fell past its top must
      // never pull a falling bead back onto the shelf.
      if (k === 2 && changed) return Math.min(surfaceY, guess)
      guess = surfaceY
      if (!changed) break
    }
    return guess
  }
  const simultaneous: {
    p: T.Vector3
    v: T.Vector3
    rate: number
    tint: T.Color
    clear: boolean
    receive?: ReceivePour
  }[] = []
  function emit(
    p: T.Vector3,
    v: T.Vector3,
    volumePerSecond: number,
    color: number,
    transparent: boolean,
    receiver?: ReceivePour,
  ) {
    if (!(volumePerSecond > 0)) return
    // A thrown glass can still be draining when the next vessel tips.
    // Only that uncommon case needs a second origin in the same frame.
    if (rate > 0)
      simultaneous.push({ p: origin.clone(), v: velocity.clone(), rate, tint: tint.clone(), clear, receive })
    receive = receiver
    origin.copy(p)
    velocity.copy(v)
    rate = volumePerSecond
    clear = transparent
    tint.setHex(color)
  }
  const along = new T.Vector3(),
    axis = new T.Vector3(),
    side = new T.Vector3()
  const up = new T.Vector3(0, 1, 0),
    rot = new T.Quaternion(),
    scale = new T.Vector3(),
    matrix = new T.Matrix4()
  const sines = Array.from({ length: sides }, (_, i) => sin((tau * i) / sides))
  const cosines = Array.from({ length: sides }, (_, i) => cos((tau * i) / sides))
  let vertex = 0,
    index = 0
  function ring(p: T.Vector3, r: number, join: boolean) {
    axis.addScaledVector(along, -axis.dot(along))
    if (axis.lengthSq() < 0.0001) {
      axis.set(Math.abs(along.y) > 0.9 ? 1 : 0, Math.abs(along.y) > 0.9 ? 0 : 1, 0)
      axis.addScaledVector(along, -axis.dot(along))
    }
    axis.normalize()
    side.crossVectors(along, axis)
    for (let i = 0; i < sides; i++) {
      const c = cosines[i],
        s = sines[i]
      const x = axis.x * c + side.x * s,
        y = axis.y * c + side.y * s,
        z = axis.z * c + side.z * s
      normals.setXYZ(vertex, x, y, z)
      points.setXYZ(vertex, p.x + x * r, p.y + y * r, p.z + z * r)
      if (join) {
        const prev = vertex - sides,
          other = i === sides - 1 ? prev + 1 - sides : prev + 1
        triangles.setXYZ(index, prev, other, vertex)
        triangles.setXYZ(index + 3, vertex, other, other + sides)
        index += 6
      }
      vertex++
    }
  }
  function sprinkle(source: Parcel) {
    if (reduced || source.splash || sinceSplash < 0.038 || source.v.y > -0.6 || free.length < 24) return
    sinceSplash = 0
    const count = Math.min(5, Math.ceil(source.ml * 2))
    for (let k = 0; k < count; k++) {
      const d = free.pop()
      if (!d) return
      const speed = Math.min(1.48, -source.v.y * (0.08 + random() * 0.23)),
        a = random() * tau
      d.p.copy(source.p)
      d.p.y = source.floor + 0.001
      d.v.set(speed * cos(a), speed * (0.45 + random() * 0.65), speed * sin(a))
      d.age = 0
      d.receive = undefined
      d.splash = true
      d.breakup = 0
      d.burst = -1
      d.floor = source.floor
      d.radius = 0.00065 + random() * 0.0015
      flying.push(d)
    }
  }
  function shape() {
    vertex = index = beads.count = 0
    let previous: T.Vector3 | undefined = flowing ? origin : undefined
    let chain = burst,
      joined = false
    const out = Math.min(0.013, Math.sqrt((rate * 1e-6) / (Math.PI * Math.max(0.25, velocity.length()))))
    let previousR = out
    for (let i = flying.length - 1; i >= 0; i--) {
      const d = flying[i]
      const intact = d.age < d.breakup
      if (intact && previous && chain === d.burst) {
        along.subVectors(d.p, previous)
        const distance = along.length()
        if (distance < 0.00015) continue
        if (distance < 0.146) {
          along.multiplyScalar(1 / distance)
          // Volume conservation: successive packets accelerate apart. The
          // stream thins and necks as it approaches capillary breakup.
          const flight = previous === origin ? Math.min(interval, d.age) : interval
          const speed = distance / Math.max(1e-6, flight)
          const radius = Math.sqrt((d.ml * 1e-6) / (Math.PI * interval * Math.max(speed, 0.25)))
          const corrugation = reduced ? 1 : 1 + 0.105 * sin(d.phase + d.age * 23)
          const r =
            Math.min(0.013, radius) * corrugation * (1 - 0.66 * smoothstep(d.age / d.breakup, 0.79, 1))
          if (!joined) ring(previous, previousR, false)
          ring(d.p, r, true)
          previousR = r
          previous = d.p
          joined = true
          continue
        }
      }
      if (!d.splash) joined = false
      if (intact) {
        chain = d.burst
        previous = d.p
        previousR = d.radius * 0.7
      } else if (!d.splash) previous = undefined
      const stretch = d.splash ? 1.18 : clamp(1 + d.v.length() * 0.34, 1, 2.4)
      const r = d.radius / Math.sqrt(stretch)
      rot.setFromUnitVectors(up, along.copy(d.v).normalize())
      scale.set(r, d.radius * stretch, r)
      matrix.compose(d.p, rot, scale)
      beads.setMatrixAt(beads.count++, matrix)
    }
    beads.visible = beads.count > 0
    if (beads.visible) beads.instanceMatrix.needsUpdate = true
    jet.visible = index > 0
    if (jet.visible) {
      for (const a of [points, normals, triangles]) {
        a.clearUpdateRanges()
        a.addUpdateRange(0, a === triangles ? index : vertex * 3)
        a.needsUpdate = true
      }
      geometry.setDrawRange(0, index)
    }
  }
  function deliver(dt: number) {
    if (rate > 0) {
      if (!flowing || origin.distanceToSquared(oldOrigin) > 0.3 ** 2) {
        burst++
        oldOrigin.copy(origin)
        oldVelocity.copy(velocity)
      }
      surface.color.copy(tint)
      surface.opacity = clear ? 0.48 : 0.89
      // Partition the actual amount emitted this frame. Rounding the number
      // of drops must never change how much the receiving glass gains.
      const count = Math.min(free.length, Math.max(1, Math.round(dt / clamp(0.05 / rate, interval, 0.13))))
      const step = dt / Math.max(1, count)
      if (!count) {
        // At very high refresh rates merge a saturated emission into the
        // nearest unsplashed parcel instead of losing volume to the pool.
        let nearest: Parcel | undefined
        let distance = Infinity
        for (const d of flying) {
          if (d.splash) continue
          const gap = d.p.distanceToSquared(origin)
          if (gap < distance) {
            nearest = d
            distance = gap
          }
        }
        if (nearest) nearest.ml += rate * dt
        else wet.land({ p: origin, floor: support(origin.x, origin.y, origin.z), ml: rate * dt, tint, clear })
      } else guess = support(origin.x, origin.y, origin.z)
      for (let i = 0; i < count; i++) {
        const f = (i + 0.5) / count,
          d = free.pop()!
        d.p.lerpVectors(oldOrigin, origin, f)
        d.v.lerpVectors(oldVelocity, velocity, f)
        d.tint.copy(tint)
        d.clear = clear
        phase = (phase + 1.6) % tau
        d.phase = phase
        d.age = -f * dt
        d.receive = receive
        d.splash = false
        d.burst = burst
        d.ml = rate * step
        d.radius = Math.min(0.008, Math.cbrt((d.ml * 1e-6 * 0.75) / Math.PI))
        d.breakup = rate < 4 ? 0 : 0.095 + 0.48 * smoothstep(rate, 3, 155)
        d.floor = landing(d.p, d.v)
        flying.push(d)
      }
      oldOrigin.copy(origin)
      oldVelocity.copy(velocity)
    }
  }
  function update(dt: number, brightness: number) {
    dt = clamp(dt, 0, 0.12)
    wet.update(dt, brightness)
    if (!rate && !flying.length && !flowing && !simultaneous.length) return
    sinceSplash += dt
    deliver(dt)
    for (const extra of simultaneous) {
      origin.copy(extra.p)
      velocity.copy(extra.v)
      tint.copy(extra.tint)
      clear = extra.clear
      receive = extra.receive
      rate = extra.rate
      flowing = false
      deliver(dt)
    }
    simultaneous.length = 0
    flowing = rate > 0
    let n = 0
    const count = flying.length
    for (let i = 0; i < count; i++) {
      const d = flying[i],
        t = dt + Math.min(0, d.age)
      if (d.receive) {
        d.ml = d.receive(d.p, d.v, t, d.floor, d.ml, d.tint, d.clear)
        if (d.ml <= 1e-8) {
          d.receive = undefined
          free.push(d)
          continue
        }
      }
      d.age += dt
      d.p.addScaledVector(d.v, t)
      d.p.y -= 0.5 * gravity * t * t
      d.v.y -= gravity * t
      if (d.p.y <= d.floor || d.age > 1.8) {
        if (!d.splash && d.p.y <= d.floor) {
          const below = d.floor - d.p.y
          // Rewind the final substep to strike the plane, not the end of the frame.
          const correction =
            (2 * below) / Math.max(0.01, -d.v.y + Math.sqrt(Math.max(0, d.v.y * d.v.y - 2 * gravity * below)))
          d.p.addScaledVector(d.v, -Math.min(t, correction))
          wet.land(d)
          sprinkle(d)
        }
        free.push(d)
      } else flying[n++] = d
    }
    for (let i = count; i < flying.length; i++) flying[n++] = flying[i]
    flying.length = n
    shape()
    rate = 0
    receive = undefined
  }
  function reset() {
    simultaneous.length = 0
    free.push(...flying)
    flying.length = 0
    wet.reset()
    flowing = false
    rate = 0
    receive = undefined
    jet.visible = beads.visible = false
  }
  function dispose() {
    reset()
    jet.removeFromParent()
    beads.removeFromParent()
    beads.dispose()
    geometry.dispose()
    beads.geometry.dispose()
    surface.dispose()
    wet.dispose()
  }
  const meltColor = new T.Color(0xd1e8f4)
  function melt(p: T.Vector3, floor: number, ml: number, melting = false) {
    wet.land({ p, floor, ml, tint: meltColor, clear: true }, melting)
  }
  return {
    emit,
    update,
    reset,
    dispose,
    wet,
    melt,
    get active() {
      return flying.length > 0 || flowing
    },
  }
}
