import * as T from 'three'
import { inside } from './layout.js'
import type { World } from './world.js'
import type { Room, Quality } from './types.js'
import type { Aperture } from './effects-bake.js'
import type { skyUniforms } from './effects-weather.js'

/** One fixed shadow map covering the current room and immediate openings.
 * The sun's receiver and depth projection stay still when the eye moves.
 * Window cutouts are analytic. The walls behind the glass must not occlude it. */
export function roomShadow(renderer: T.WebGLRenderer, sun: T.DirectionalLight, world: World, tier: Quality) {
  const size = { high: 1024, medium: 768, low: 512 }[tier]
  const oldShadow = sun.shadow,
    target = sun.target.position.clone()
  const shadow = oldShadow.clone()
  sun.shadow = shadow
  const wasEnabled = renderer.shadowMap.enabled
  const oldCast = sun.castShadow
  renderer.shadowMap.enabled = true
  sun.castShadow = true
  shadow.autoUpdate = false
  shadow.mapSize.set(size, size)
  shadow.bias = -0.00024
  shadow.normalBias = 0.014
  shadow.radius = 2
  const at: [number, number] = [0, 0]
  let zone: Room | undefined
  function update(eye: T.Vector3) {
    at[0] = eye.x
    at[1] = eye.z
    if (zone && inside(at, zone)) return
    const room = world.plan.rooms.find((r) => inside(at, r))
    if (!room || zone === room) return
    zone = room
    const [x, z] = room.at,
      [w, d] = room.size
    const radius = Math.min(9, Math.hypot(w, d, world.plan.height) * 0.5 + 1.18)
    sun.target.position.set(x + w * 0.5, world.plan.height * 0.5, z + d * 0.5)
    sun.target.updateMatrixWorld()
    Object.assign(shadow.camera, {
      left: -radius,
      right: radius,
      top: radius,
      bottom: -radius,
      near: 0.1,
      far: 23,
    })
    shadow.camera.updateProjectionMatrix()
    shadow.needsUpdate = true
  }
  function dispose() {
    renderer.shadowMap.enabled = wasEnabled
    sun.castShadow = oldCast
    sun.target.position.copy(target)
    sun.target.updateMatrixWorld()
    shadow.dispose()
    sun.shadow = oldShadow
  }
  return { update, dispose }
}

/** Stable particles distributed along the incident sunlight from real openings.
 * Vertex code shears them with the same direction as the window lighting and
 * the depth buffer clips them to visible surfaces. One call for the active zone. */
export function lightDust(
  scene: T.Scene,
  windows: Array<{ pane: Aperture; room: Room }>,
  sky: ReturnType<typeof skyUniforms>,
) {
  const geom = new T.BufferGeometry()
  const count = 218
  const xyz = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    xyz[i * 3] = ((i * 0.7548776662) % 1) - 0.5
    xyz[i * 3 + 1] = ((i * 0.569840291) % 1) - 0.5
    xyz[i * 3 + 2] = (i * 0.6180339887) % 1
  }
  geom.setAttribute('position', new T.BufferAttribute(xyz, 3))
  const center = new T.Vector3(),
    box = new T.Vector4(),
    inward = new T.Vector3(),
    bound = new T.Vector4()
  const mat = new T.ShaderMaterial({
    transparent: true,
    blending: T.AdditiveBlending,
    depthWrite: false,
    uniforms: {
      ...sky,
      center: { value: center },
      inward: { value: inward },
      bounds: { value: bound },
      size: { value: box },
    },
    vertexShader: `
      uniform vec3 center, inward, loftSun;
      uniform vec4 size, bounds;
      uniform float loftClock,loftBeam;
      varying float strength;
      void main(){
        float phase=position.z*438.;
        vec2 drift=.037*vec2(sin(loftClock*.46+phase),cos(loftClock*.41+phase));
        vec2 plane=size.xy*position.xy+drift;
        vec3 tangent=vec3(inward.z,0.,-inward.x);
        vec3 p=center+tangent*plane.x+vec3(0.,plane.y,0.);
        p-=loftSun*(.08+position.z*size.z+sin(loftClock*.24+phase)*.046);
        vec4 eye=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*eye;
        vec2 edge=min(p.xz-bounds.xy,bounds.zw-p.xz);
        float attenuation=smoothstep(.07,.35,min(p.y,min(edge.x,edge.y)))*smoothstep(.15,.43,-eye.z);
        strength=attenuation*loftBeam*(.18+.15*sin(loftClock*.87+phase))*size.w;
        gl_PointSize=clamp(4.2/max(.12,-eye.z),1.25,3.8);
      }
    `,
    fragmentShader: `
      uniform vec3 loftTint;
      varying float strength;
      void main(){
        vec2 offset=gl_PointCoord*2.-1.;
        gl_FragColor=vec4(loftTint,strength*(1.-smoothstep(.05,1.,dot(offset,offset))));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
  const points = new T.Points(geom, mat)
  points.name = 'loft5/light-dust'
  points.frustumCulled = false
  points.userData.pickThrough = true
  points.visible = false
  scene.add(points)
  const at: [number, number] = [0, 0]
  function update(eye: T.Vector3, enabled: boolean, tier: Quality) {
    at[0] = eye.x
    at[1] = eye.z
    points.visible = false
    if (!enabled || tier === 'low' || sky.loftBeam.value < 0.07) return
    const sun = sky.loftSun.value
    let best = 0
    for (const { pane, room } of windows) {
      if (!inside(at, room)) continue
      const incidence = -pane.normal.dot(sun)
      const score = pane.width * pane.height * incidence
      if (incidence < 0.08 || score <= best) continue
      best = score
      center.copy(pane.center)
      inward.copy(pane.normal)
      box.set(pane.width, pane.height, Math.min(4.7, 2.4 / Math.max(0.06, sun.y)), Math.min(1, incidence * 2))
      bound.set(...room.at, room.at[0] + room.size[0], room.at[1] + room.size[1])
      points.visible = true
    }
    geom.setDrawRange(0, tier === 'high' ? count : 90)
  }
  return {
    update,
    dispose() {
      points.removeFromParent()
      geom.dispose()
      mat.dispose()
    },
  }
}
