import * as T from 'three'
import type { Cup } from './devicesKitchen.js'

// Visual heat is local to this scene. The liquid solver remains responsible
// for volume, the tilted free surface and the composition of a refill.
export function mugSteam(scene: T.Scene, vessels: Cup[]) {
  const mugs = vessels
    .filter((c) => c.p.kind === 'mug')
    .map((cup, i) => ({ cup, seed: i * 2.4, amount: 0, color: 0, since: 0 }))
  if (!mugs.length) return
  const sun = scene.children.find((o): o is T.DirectionalLight => o instanceof T.DirectionalLight)
  const source = new T.InstancedBufferAttribute(new Float32Array(4 * mugs.length), 4)
  const heat = new T.InstancedBufferAttribute(new Float32Array(4 * mugs.length), 4)
  const geometry = new T.InstancedBufferGeometry()
  geometry.setAttribute('source', source.setUsage(T.DynamicDrawUsage))
  geometry.setAttribute('heat', heat.setUsage(T.DynamicDrawUsage))
  // Three soft filaments per mug in one draw. Their centres move in world
  // space, with the feathered edges expanded across the observer's view.
  const positions: number[] = [],
    faces: number[] = []
  for (let strand = -1; strand <= 1; strand++) {
    for (let j = 0; j <= 18; j++) {
      const n = positions.length / 3
      positions.push(-1, j / 18, strand, 1, j / 18, strand)
      if (j) faces.push(n - 2, n - 1, n, n, n - 1, n + 1)
    }
  }
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geometry.setIndex(faces)
  geometry.instanceCount = 0
  const light = new T.Vector4()
  const clock = { value: 0 }
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    uniforms: { light: { value: light }, clock },
    vertexShader: `
      uniform float clock;
      uniform vec4 light;
      attribute vec4 source, heat;
      varying vec4 mist;
      void main() {
        float t = position.y, strand = position.z, r = source.w;
        float phase = heat.z + strand * 2.09;
        float wave = (1.85 + .15 * strand) * clock - 7. * t + phase;
        float drift = 1.38 * clock - 5. * t + heat.z;
        float width = (.17 + .39*t) * (1. + .26*sin(wave*1.41));
        vec3 p = source.xyz;
        p.y += t * r * (3.74 + .65*heat.x + .38*sin(phase));
        p.xz += r * (.13 + .24*t) * vec2(sin(wave), cos(wave*.84 + phase));
        p.xz += r * t * vec2(.52*sin(drift), .43*cos(drift*.81));
        vec4 eye = viewMatrix * vec4(p, 1.);
        eye.x += r * width * position.x;
        gl_Position = projectionMatrix * eye;

        vec3 view = cameraPosition - source.xyz;
        float reach = 1. - smoothstep(.85, 2.55, length(view));
        float scatter = smoothstep(-.28, .96, -dot(normalize(view), light.xyz)) * light.w;
        float fade = smoothstep(0., .14, t) * (1. - smoothstep(.28, 1., t));
        float pulse = .76 + .16*sin(wave*1.68) + .08*cos(4.1*wave + phase);
        float warmth = 1. - smoothstep(18., 180., clock - heat.w);
        mist = vec4(position.x, heat.x * heat.y * warmth * reach * fade * pulse, scatter, light.w);
      }`,
    fragmentShader: `
      varying vec4 mist;
      void main() {
        float edge = abs(mist.x);
        float core = 1. - smoothstep(.05, 1., edge);
        float halo = smoothstep(.08, .55, edge);
        float alpha = mist.y * core * (.098 + .028*mist.w + (.085 + .12*halo)*mist.z);
        vec3 fog = mix(vec3(.79,.84,.91), vec3(1.,.91,.73), mist.z);
        gl_FragColor = vec4(fog, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  material.forceSinglePass = true
  const mesh = new T.Mesh(geometry, material)
  mesh.name = 'loft5/steam'
  mesh.frustumCulled = false
  mesh.renderOrder = 4
  mesh.visible = false
  mesh.userData.pickThrough = mesh.userData.moving = true
  mesh.raycast = () => {}
  scene.add(mesh)

  const sphere = new T.Sphere()
  const point = new T.Vector3()
  const eye = new T.Vector3()
  const direction = new T.Vector3()
  const frustum = new T.Frustum()
  const projection = new T.Matrix4()
  let elapsed = 0
  function update(dt: number, camera: T.Camera | undefined, enabled: boolean) {
    elapsed += dt
    mesh.visible = false
    geometry.instanceCount = 0
    let prepared = false
    for (const mug of mugs) {
      const { state, holder, normal, drink, radius, lip, g } = mug.cup
      if (
        state.broken || state.sealed || state.water || !state.amount ||
        (state.color !== 0x552719 && state.color !== 0xb55a1c)
      ) {
        mug.amount = 0
        continue
      }
      if (state.amount > mug.amount || mug.color !== state.color) mug.since = elapsed
      mug.amount = state.amount
      mug.color = state.color
      const age = elapsed - mug.since
      if (!enabled || !camera) continue
      if (age >= 180 || !g.visible || !drink.mesh.visible || normal.y <= 0.72) continue
      const fill = T.MathUtils.smoothstep(state.amount / state.capacity, 0.015, 0.62)
      if (fill <= 0 || drink.normal.y <= 0.1) continue
      point.set(0, Math.min(lip, drink.axisLevel), 0).applyMatrix4(holder.matrixWorld)
      if (!prepared) {
        camera.getWorldPosition(eye)
        projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
        frustum.setFromProjectionMatrix(projection)
        prepared = true
      }
      if (eye.distanceToSquared(point) >= 2.55 ** 2) continue
      const span = Math.min(0.055, radius)
      sphere.center.copy(point).y += span * 2.25
      sphere.radius = span * 2.75
      if (!frustum.intersectsSphere(sphere)) continue
      const i = geometry.instanceCount++
      const tilt = T.MathUtils.smoothstep(normal.y, 0.72, 0.96)
      set(source, i, point.x, point.y, point.z, span)
      set(heat, i, fill, tilt, mug.seed, mug.since)
    }
    if (!geometry.instanceCount) return
    if (sun) {
      direction.subVectors(sun.position, sun.target.position).normalize()
      light.set(direction.x, direction.y, direction.z, Math.min(1, sun.intensity * 0.55))
    }
    mesh.visible = true
    clock.value = elapsed
  }
  function dispose() {
    mesh.removeFromParent()
    geometry.dispose()
    material.dispose()
  }
  return { update, dispose }
}

// Keep the buffers of stationary mugs resident. Most frames only advance time.
function set(a: T.InstancedBufferAttribute, i: number, x: number, y: number, z: number, w: number) {
  if (
    a.getX(i) === Math.fround(x) && a.getY(i) === Math.fround(y) &&
    a.getZ(i) === Math.fround(z) && a.getW(i) === Math.fround(w)
  ) return
  a.setXYZW(i, x, y, z, w)
  a.needsUpdate = true
}
