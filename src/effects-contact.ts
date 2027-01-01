import * as T from 'three'
import { onSlab } from './architecture.js'
import type { Patch } from './still-life.js'
import type { skyAt } from './effects-weather.js'
import { footprint, inside } from './layout.js'
import { offset, onTop, propBox, tread, type Loose } from './furniture.js'
import type { World } from './world.js'

/** Soft footprints of loose props cannot be baked into a room. Clamp each
 * shadow to its supporting surface so it cannot hang over a table edge. */
export function contactPatch(world: World, prop: Loose) {
  if (prop.broken || world.player.held === prop) return
  const { x, z, width, depth, height } = propBox(prop)
  const base = prop.y - height / 2
  let support = 0,
    left = -Infinity,
    right = Infinity,
    north = -Infinity,
    south = Infinity
  // A contact belongs to the nearest surface under the prop, irrespective of
  // which level the viewer occupies. Clip at the edge of a landing, too.
  for (const slab of world.structure.pieces) {
    if (slab.kind !== 'deck' && slab.kind !== 'lift') continue
    if (slab.top <= support || slab.top > base + 0.022 || !onSlab(slab, x, z)) continue
    support = slab.top
    left = slab.x - slab.width / 2
    right = slab.x + slab.width / 2
    north = slab.z - slab.depth / 2
    south = slab.z + slab.depth / 2
  }
  for (const item of world.plan.objects) {
    if (!onTop(item, x, z)) continue
    const top =
      item.type === 'stairs'
        ? tread(item, x, z)
        : (item.base ?? 0) + item.size[1] * (item.type === 'sofa' ? 0.51 : 1)
    if (top < support || top > base + 0.022) continue
    support = top
    const bounds = footprint(item)
    left = bounds.x - bounds.width / 2
    right = bounds.x + bounds.width / 2
    north = bounds.z - bounds.depth / 2
    south = bounds.z + bounds.depth / 2
  }
  const gap = Math.max(0, base - support)
  if (gap > 0.23) return
  const spread = 0.135 + gap * 0.63
  const x0 = Math.max(left, x - width / 2 - spread),
    x1 = Math.min(right, x + width / 2 + spread)
  const z0 = Math.max(north, z - depth / 2 - spread),
    z1 = Math.min(south, z + depth / 2 + spread)
  return { x0, x1, z0, z1, y: support + 0.0013, width, depth, strength: 1 - gap / 0.23 }
}

/** A single instanced pass, including the small objects added by dressing.
 * One tight contact and one softer lobe displaced away from the light.
 * Only their receiving quads are clipped; the shadow centre stays put. */
export function looseContacts(scene: T.Scene, world: World) {
  const fixtures = new Map<string, T.Object3D>()
  const lights: { point: T.PointLight; pos: T.Vector3; intensity: number }[] = []
  scene.traverse((node) => {
    if (node.userData.stillLife) fixtures.set(node.userData.furniture, node)
    if (node instanceof T.PointLight && !node.userData.loftDay && !node.userData.loftCandle)
      lights.push({ point: node, pos: new T.Vector3(), intensity: -1 })
  })
  const groups = world.plan.objects.flatMap((item) => {
    const group = fixtures.get(item.id)
    if (!group) return []
    const patches: Patch[] = group.userData.stillLife
    return [
      {
        item,
        patches: patches.filter((p) => p.kind !== 'proofs'),
        details: group.getObjectByName('loft5/still-life'),
        visible: false,
      },
    ]
  })
  const capacity = world.props.length + groups.reduce((s, g) => s + g.patches.length, 0)
  if (!capacity) return
  const geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  function channel(key: string) {
    const attribute = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4)
    geometry.setAttribute(key, attribute)
    return attribute
  }
  const shape = channel('footprint'),
    cast = channel('penumbra'),
    profile = channel('profile')
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 footprint, penumbra, profile;
      varying vec4 patchCoord, geometryData;
      varying vec2 offsetLight;
      void main(){
        vec4 p=instanceMatrix*vec4(position,1.);
        mat2 local=mat2(profile.x,profile.y,-profile.y,profile.x);
        patchCoord=vec4(local*(p.xz-footprint.xy),footprint.zw);
        offsetLight=local*penumbra.xy;
        geometryData=vec4(profile.zw,penumbra.zw);
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader: `
      varying vec4 patchCoord,geometryData;
      varying vec2 offsetLight;
      float border(vec2 uv) {
        float r=geometryData.x;
        vec2 d=abs(uv)-patchCoord.zw+r;
        return length(max(d,0.))+min(0.,max(d.x,d.y))-r;
      }
      void main(){
        float blur=geometryData.z;
        float seat=1.-smoothstep(-.5*blur,blur,border(patchCoord.xy));
        float haze=1.-smoothstep(-.42*geometryData.w,geometryData.w,border(patchCoord.xy-offsetLight));
        gl_FragColor=vec4(.008,.003,.001,geometryData.y*(.48*seat+.36*haze));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.InstancedMesh(geometry, material, capacity)
  mesh.count = 0
  mesh.frustumCulled = false
  mesh.userData.pickThrough = true
  mesh.raycast = () => {}
  mesh.name = 'loft5/contacts'
  scene.add(mesh)
  const transform = new T.Matrix4()
  let previous: ReturnType<typeof skyAt> | undefined
  let revision = -1,
    moving = false,
    held: Loose | null = null
  const broken = new Uint8Array(world.props.length)
  function add(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    round: boolean,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    strength = 1,
    c = 1,
    s = 0,
  ) {
    if (x1 <= x0 || z1 <= z0) return
    const i = mesh.count++
    transform.makeScale(x1 - x0, 1, z1 - z0).setPosition((x0 + x1) / 2, y, (z0 + z1) / 2)
    mesh.setMatrixAt(i, transform)
    const gap = (1 - strength) * 0.23
    const radius = Math.min(w, d) * 0.5
    shape.setXYZW(i, x, z, w * 0.5, d * 0.5)
    profile.setXYZW(i, c, s, round ? radius : Math.min(0.009, radius * 0.31), strength)
    const room = world.plan.rooms.find((r) => inside([x, z], r))
    let dx = 0,
      dz = 0,
      best = 0
    if (previous && room && world.plan.windows?.some((p) => p.room === room.id)) {
      dx = -previous.direction.x
      dz = -previous.direction.z
      best = previous.beam * 0.09
      dx *= best
      dz *= best
    }
    for (const { pos, intensity, point } of lights) {
      if (intensity <= 0 || pos.y < y || !room || !inside([pos.x, pos.z], room)) continue
      const u = x - pos.x,
        v = z - pos.z
      const dist = u * u + v * v
      if (dist < 0.0004 || (point.distance > 0 && dist > point.distance ** 2)) continue
      const power = intensity / (0.02 + dist + (pos.y - y) ** 2)
      if (power > best) {
        best = power
        dx = u * power
        dz = v * power
      }
    }
    const distance = Math.min(0.071, h * 0.43 + 0.46 * gap)
    const scale = distance / Math.max(0.18, Math.hypot(dx, dz))
    cast.setXYZW(
      i,
      dx * scale,
      dz * scale,
      0.009 + Math.min(0.015, h * 0.11) + gap * 0.32,
      0.019 + Math.min(0.062, h * 0.52) + gap * 0.62,
    )
  }
  function update(enabled: boolean, sky?: ReturnType<typeof skyAt>) {
    mesh.visible = enabled
    if (!enabled) return
    let dirty = revision !== world.revision || previous !== sky || held !== world.player.held || moving
    moving = false
    for (let i = 0; i < world.props.length; i++) {
      const p = world.props[i]
      if (broken[i] !== Number(!!p.broken)) {
        broken[i] = Number(!!p.broken)
        dirty = true
      }
      if (p.moving && !p.broken) moving = true
    }
    for (const group of groups) {
      const on = !!group.details?.visible
      if (on !== group.visible) {
        group.visible = on
        dirty = true
      }
    }
    for (const l of lights) {
      if (l.intensity !== l.point.intensity) {
        l.intensity = l.point.intensity
        dirty = true
      }
    }
    if (!dirty && !moving) return
    revision = world.revision
    previous = sky
    held = world.player.held
    for (const l of lights) l.point.getWorldPosition(l.pos)
    mesh.count = 0
    for (const p of world.props) {
      const patch = contactPatch(world, p)
      if (!patch) continue
      const { x0, x1, z0, z1, y, strength } = patch
      const [rx, ry, rz, rw] = p.rotation
      const [w, h, d] = p.size
      if (rx * rx + rz * rz > 0.002) {
        add(p.x, y, p.z, patch.width * 0.84, patch.depth * 0.84, h, true, x0, x1, z0, z1, strength)
        continue
      }
      const c = 1 - 2 * ry * ry,
        s = 2 * ry * rw
      const cup = p.kind === 'mug',
        lens = p.kind === 'camera'
      const x = cup ? -w * 0.14 : 0,
        z = lens ? d * 0.21 : 0
      add(
        p.x + c * x + s * z,
        y,
        p.z - s * x + c * z,
        w * (cup ? 0.62 : 0.98),
        d * (cup ? 0.82 : lens ? 0.55 : 0.98),
        h,
        cup || p.kind === 'bottle',
        x0,
        x1,
        z0,
        z1,
        strength,
        c,
        s,
      )
    }
    for (const { item, visible, patches } of groups) {
      const { x, z, width, depth } = footprint(item)
      const top = (item.base ?? 0) + item.size[1] + 0.0013
      const turn = item.yaw === 90 || item.yaw === 270
      for (const p of patches) {
        if (!visible && !p.fixture) continue
        const [u, v] = offset(item, p.z, p.x)
        const w = turn ? p.depth : p.width,
          d = turn ? p.width : p.depth
        const h =
          p.kind === 'monitor' || p.kind === 'vase' || p.kind === 'pencils' ? 0.16 : p.round ? 0.066 : 0.025
        const margin = item.asset === 'table.pedestal' ? 0.012 : 0.145
        add(
          u,
          top,
          v,
          w * 0.96,
          d * 0.96,
          h,
          !!p.round,
          Math.max(x - width / 2, u - w / 2 - margin),
          Math.min(x + width / 2, u + w / 2 + margin),
          Math.max(z - depth / 2, v - d / 2 - margin),
          Math.min(z + depth / 2, v + d / 2 + margin),
        )
      }
    }
    shape.needsUpdate = cast.needsUpdate = profile.needsUpdate = mesh.instanceMatrix.needsUpdate = true
  }
  function dispose() {
    mesh.removeFromParent()
    mesh.dispose()
    geometry.dispose()
    material.dispose()
  }
  return { update, dispose }
}
