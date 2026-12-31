import * as T from 'three'
import { onSlab } from './architecture.js'
import { footprint } from './layout.js'
import { onTop, propBox, tread, type Loose } from './furniture.js'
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
    const top = item.type === 'stairs'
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
  const spread = 0.047 + gap * 0.6
  const x0 = Math.max(left, x - width / 2 - spread),
    x1 = Math.min(right, x + width / 2 + spread)
  const z0 = Math.max(north, z - depth / 2 - spread),
    z1 = Math.min(south, z + depth / 2 + spread)
  return { x0, x1, z0, z1, y: support + 0.0013, width, depth, strength: 1 - gap / 0.23 }
}

export function looseContacts(scene: T.Scene, world: World) {
  const capacity = world.props.length
  if (!capacity) return
  const geometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const shape = new T.InstancedBufferAttribute(new Float32Array(4 * capacity), 4)
  const strength = new T.InstancedBufferAttribute(new Float32Array(capacity), 1)
  geometry.setAttribute('footprint', shape)
  geometry.setAttribute('strength', strength)
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      attribute vec4 footprint;
      attribute float strength;
      varying vec3 contact;
      void main() {
        vec4 p = instanceMatrix * vec4(position,1.);
        contact = vec3((p.xz - footprint.xy) / footprint.zw, strength);
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `
      varying vec3 contact;
      void main() {
        float weight = 1. - smoothstep(.08,.82,length(contact.xy));
        gl_FragColor = vec4(.008,.003,.001,.79 * weight * contact.z);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.InstancedMesh(geometry, material, capacity)
  mesh.frustumCulled = false
  mesh.userData.pickThrough = true
  mesh.raycast = () => {}
  mesh.name = 'loft5/contacts'
  scene.add(mesh)
  const transform = new T.Matrix4()
  let broken = 0,
    revision = -1,
    moving = false,
    held: Loose | null = null
  function update(enabled: boolean) {
    mesh.visible = enabled
    if (!enabled) return
    let missing = 0,
      dynamic = false
    for (const p of world.props) {
      if (p.broken) missing++
      else if (p.moving) dynamic = true
    }
    if (
      missing === broken &&
      !dynamic &&
      !moving &&
      held === world.player.held &&
      revision === world.revision
    )
      return
    broken = missing
    revision = world.revision
    held = world.player.held
    moving = dynamic
    let i = 0
    for (const prop of world.props) {
      const patch = contactPatch(world, prop)
      if (!patch) continue
      const { x0, x1, z0, z1, y, width, depth } = patch
      transform.makeScale(x1 - x0, 1, z1 - z0).setPosition((x0 + x1) / 2, y, (z0 + z1) / 2)
      mesh.setMatrixAt(i, transform)
      shape.setXYZW(i, prop.x, prop.z, width + 0.037, depth + 0.037)
      strength.setX(i++, patch.strength)
    }
    mesh.count = i
    shape.needsUpdate = strength.needsUpdate = mesh.instanceMatrix.needsUpdate = true
  }
  function dispose() {
    mesh.removeFromParent()
    mesh.dispose()
    geometry.dispose()
    material.dispose()
  }
  return { update, dispose }
}
