import { edgeSpan } from './architecture.js'
import { architectureMesh, slabFace } from './architecture-mesh.js'
import { decorate } from './collection.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { inside, wall, wallsFor, type Opening } from './layout.js'
import { steps } from './furniture.js'
import { makeProp, propAtlas } from './models.js'
import type { World } from './world.js'
import type { Target } from './types.js'

/** One ray, one visible front-most surface. The action belongs to its instance. */
export function pick(world: World, scene: T.Scene, ray: T.Raycaster): Target | null {
  for (const hit of ray.intersectObjects(scene.children, true)) {
    let node: T.Object3D | null = hit.object
    let ignore = false,
      id: string | undefined
    while (node) {
      if (!node.visible || node.userData.pickThrough) {
        ignore = true
        break
      }
      if (node.userData.loftId) id = node.userData.loftId
      node = node.parent
    }
    if (!ignore) return id ? world.target(id) : null
  }
  return null
}

// Group repeated static geometry by material and local cell. Interactive
// subtrees stay independent so each lamp/door keeps its own action id.
function batchStatic(scene: T.Scene) {
  const groups = new Map<string, T.Mesh<T.BufferGeometry, T.Material>[]>()
  function collect(node: T.Object3D) {
    if (node.userData.loftId) return
    if (node instanceof T.Mesh && !Array.isArray(node.material)) {
      const [x, z] = [node.matrixWorld.elements[12], node.matrixWorld.elements[14]]
      const key = [
        node.parent?.id,
        node.geometry.id,
        node.userData.zone,
        node.userData.surface,
        node.material.id,
        Math.floor(x / 8),
        Math.floor(z / 8),
      ].join('/')
      const items = groups.get(key)
      if (items) items.push(node)
      else groups.set(key, [node])
    }
    for (const child of node.children) collect(child)
  }
  scene.updateMatrixWorld(true)
  collect(scene)
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue
    const base = meshes[0]
    const parent = base.parent!
    const batch = new T.InstancedMesh(base.geometry, base.material, meshes.length)
    meshes.forEach((mesh, i) => {
      batch.setMatrixAt(i, mesh.matrix)
      mesh.removeFromParent()
    })
    batch.userData = { ...base.userData }
    batch.computeBoundingSphere()
    parent.add(batch)
  }
}

// The plan describes the finished passage. Leave a rebate behind the timber
// instead of rendering plaster, skirting and wood at the very same depth.
// Two neighbouring apertures can share a narrow pier or even touch.
function doorLinings({ doors, plan }: World) {
  return doors.map((door) => {
    const axis = door.alongX ? 0 : 1
    const cross = 1 - axis
    const half = door.width / 2
    let left = 0.064,
      right = 0.064
    const rooms = door.between.map((id) => plan.rooms.find((r) => r.id === id)!)
    // Use the canonical edge accepted by opening(), even for rounded input coordinates.
    const edge = Math.max(rooms[0].at[cross], rooms[1].at[cross])
    for (const room of rooms) {
      const [start, end] = edgeSpan(room, axis, edge, door.at[axis] - half, door.at[axis] + half)!
      left = Math.min(left, door.at[axis] - half - start)
      right = Math.min(right, end - door.at[axis] - half)
    }
    for (const other of doors) {
      if (other === door || other.alongX !== door.alongX || Math.abs(other.at[cross] - door.at[cross]) > 1e-6)
        continue
      const delta = other.at[axis] - door.at[axis]
      const space = Math.max(0, (Math.abs(delta) - half - other.width / 2) / 2)
      if (delta < 0) left = Math.min(left, space)
      else right = Math.min(right, space)
    }
    const a = Math.min(0.026, left * 0.75)
    const b = Math.min(0.026, right * 0.75)
    const cut: Opening = { ...door, at: [...door.at], width: door.width + a + b, height: door.height + 0.026 }
    cut.at[axis] += (b - a) / 2
    return { door, cut, left, right }
  })
}

// Keep the deep reveal as one solid U. A separate stepped architrave on
// each face picks up light from the room it faces. One draw per U profile.
function joinery(width: number, height: number, left: number, right: number, casing: boolean) {
  const members: T.BufferGeometry[] = []
  const edge = width / 2
  function board(x: number, y: number, z: number, w: number, h: number, d: number, r: number) {
    if (w < 1e-6 || h < 1e-6) return
    const member = new RoundedBoxGeometry(w, h, d, 1, Math.min(w * 0.48, r))
    members.push(member.translate(x, y, z))
  }
  if (!casing) {
    const l = Math.min(0.036, left),
      r = Math.min(0.036, right)
    board(-edge - l / 2, height / 2, 0, l, height, 0.096, 0.0018)
    board(edge + r / 2, height / 2, 0, r, height, 0.096, 0.0018)
    board((r - l) / 2, height + 0.018, 0, width + l + r, 0.036, 0.096, 0.0018)
  } else {
    // Thin return behind the eased front edge. The skirting terminates inside it.
    for (const [inset, z, depth, bevel] of [
      [0.005, 0.046, 0.014, 0.001],
      [0.011, 0.053, 0.008, 0.002],
    ]) {
      const l = Math.max(0, left - (inset > 0.005 ? 0.004 : 0)),
        r = Math.max(0, right - (inset > 0.005 ? 0.004 : 0))
      const top = 0.064 - (inset > 0.005 ? 0.004 : 0)
      board(-edge - (l + inset) / 2, (height + inset) / 2, z, l - inset, height + inset, depth, bevel)
      board(edge + (r + inset) / 2, (height + inset) / 2, z, r - inset, height + inset, depth, bevel)
      board((r - l) / 2, height + (top + inset) / 2, z, width + l + r, top - inset, depth, bevel)
    }
  }
  const merged = mergeGeometries(members)
  for (const g of members) g.dispose()
  return merged
}

export function buildScene(world: World) {
  const scene = new T.Scene()
  scene.background = new T.Color('#ded4bd')
  scene.add(new T.HemisphereLight('#fff5e3', '#dfc4a0', 1.55))
  const light = new T.DirectionalLight('#fff4dd', 0.85)
  light.position.set(-5, 7, 3)
  scene.add(light)
  const { plan } = world
  const materials = new Map<string, T.MeshStandardMaterial>()
  const geometry = new Map<string, T.BufferGeometry>()
  function mat(color: string, grainHeight = 0) {
    const key = grainHeight ? color + '/' + grainHeight : color
    if (!materials.has(key)) {
      const material = new T.MeshStandardMaterial({ color, roughness: 0.76 })
      if (grainHeight) material.userData.grainHeight = grainHeight
      materials.set(key, material)
    }
    return materials.get(key)!
  }
  function box(
    parent: T.Object3D,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string | T.MeshStandardMaterial,
    round = 0,
  ) {
    const key = round ? [w, h, d, round].join(',') : 'cube'
    if (!geometry.has(key))
      geometry.set(
        key,
        round
          ? new RoundedBoxGeometry(w, h, d, 2, Math.min(round, w * 0.49, h * 0.49, d * 0.49))
          : new T.BoxGeometry(),
      )
    const m = new T.Mesh(geometry.get(key), typeof color === 'string' ? mat(color) : color)
    if (!round) m.scale.set(w, h, d)
    m.position.set(x, y, z)
    parent.add(m)
    return m
  }
  for (const r of plan.rooms) {
    const [w, d] = r.size,
      x = r.at[0] + w / 2,
      z = r.at[1] + d / 2
    if (r.outline) {
      for (const ceiling of [false, true]) {
        const face = new T.Mesh(
          slabFace(r.outline, ceiling),
          mat(ceiling ? '#fcf8f2' : (r.floor ?? '#947052')),
        )
        face.position.y = ceiling ? plan.height : 0
        face.userData = { zone: r.id, surface: ceiling ? 'plaster' : 'floor' }
        scene.add(face)
      }
      continue
    }
    box(scene, x, -0.05, z, w, 0.1, d, r.floor ?? '#947052').userData = { zone: r.id, surface: 'floor' }
    box(scene, x, plan.height + 0.05, z, w, 0.1, d, '#fcf8f2').userData = { zone: r.id, surface: 'plaster' }
  }
  const linings = doorLinings(world)
  const plaster = linings.length
    ? wallsFor(
        plan,
        linings.map((s) => s.cut),
      )
    : world.walls
  for (const b of plaster) {
    const h = plan.height - b.bottom
    const panel = box(scene, b.x, b.bottom + h / 2, b.z, b.width, h, b.depth, b.color)
    panel.rotation.y = b.angle ?? 0
    panel.userData = {
      zone: b.zone,
      surface: 'plaster',
    }
    if (!b.bottom) {
      // Only thicken perpendicular to the wall. Extending the ends would
      // expose skirting inside a narrow pier between two adjacent openings.
      const alongX = b.angle !== undefined || b.depth === wall
      box(
        scene,
        b.x,
        0.045,
        b.z,
        b.width + (alongX ? 0 : 0.02),
        0.09,
        b.depth + (alongX ? 0.02 : 0),
        '#b5a48c',
      ).rotation.y = b.angle ?? 0
    }
  }
  for (const win of plan.windows ?? []) {
    const room = plan.rooms.find((r) => r.id === win.room)!
    const [x, z] = room.at,
      [w, d] = room.size
    const [u, v, angle] = {
      north: [x + win.offset, z + 0.052, 0],
      south: [x + win.offset, z + d - 0.052, Math.PI],
      west: [x + 0.052, z + win.offset, Math.PI / 2],
      east: [x + w - 0.052, z + win.offset, -Math.PI / 2],
    }[win.side]
    const frame = new T.Group()
    frame.name = win.id
    frame.position.set(u, win.sill + win.height / 2, v)
    frame.rotation.y = angle
    scene.add(frame)
    const glass = new T.Mesh(new T.PlaneGeometry(win.width, win.height), mat('#7897b1'))
    glass.userData = { zone: room.id, surface: 'glass' }
    frame.add(glass)
    const n = Math.max(1, Math.round(win.width / 0.9)),
      ink = '#352f2d'
    for (let i = 0; i <= n; i++)
      box(frame, win.width * (i / n - 0.5), 0, 0.021, 0.043, win.height, 0.052, ink)
    for (const y of [-0.5, 0.19, 0.5])
      box(frame, 0, win.height * y, 0.023, win.width + 0.05, 0.047, 0.061, ink)
    box(frame, 0, -win.height / 2 - 0.035, 0.043, win.width + 0.12, 0.07, 0.155, '#79523a', 0.009)
  }
  const updates = architectureMesh(world, scene, box, mat)
  for (const { door: d, left, right } of linings) {
    const frame = new T.Group()
    frame.userData.loftId = d.id
    frame.position.set(d.at[0], 0, d.at[1])
    frame.rotation.y = d.alongX ? 0 : -Math.PI / 2
    scene.add(frame)
    const shape = (casing: boolean) => {
      const key = ['jamb', d.width, d.height, left, right, casing].join('/')
      if (!geometry.has(key)) geometry.set(key, joinery(d.width, d.height, left, right, casing))
      return geometry.get(key)!
    }
    // The sign encodes the long axis of the header for its underside.
    const grainHeight = d.alongX ? d.height : -d.height
    const core = new T.Mesh(shape(false), mat('#775239', grainHeight))
    core.userData = { zone: d.between[0], surface: 'wood' }
    frame.add(core)
    const panel = new T.Group()
    frame.add(panel)
    const slab = box(panel, 0, d.height / 2, 0, d.width, d.height, 0.05, mat('#73482f', grainHeight))
    slab.userData = { zone: d.between[0], surface: 'wood' }
    const insets: T.Mesh[] = [],
      handles: T.Mesh[] = []
    for (const side of [-1, 1]) {
      const span = side < 0 ? left : right
      if (span > 0.045) {
        const button = box(frame, side * (d.width / 2 + 0.031), 1.1, 0, 0.028, 0.14, 0.12, '#bb914b', 0.003)
        button.material.metalness = 0.56
        button.material.roughness = 0.32
      }
      const sample: [number, number] = d.alongX
        ? [d.at[0], d.at[1] + side * 0.07]
        : [d.at[0] - side * 0.07, d.at[1]]
      const zone =
        d.between.find((id) =>
          inside(
            sample,
            plan.rooms.find((r) => r.id === id)!,
          ),
        ) ?? d.between[0]
      const trim = new T.Mesh(shape(true), mat('#896044', grainHeight))
      trim.scale.z = side
      trim.userData = { zone, surface: 'wood' }
      frame.add(trim)
      const inset = box(
        panel,
        0,
        d.height / 2,
        side * 0.026,
        d.width - 0.18,
        d.height - 0.21,
        0.004,
        mat('#976443', grainHeight),
      )
      inset.userData = { zone, surface: 'wood' }
      const handle = box(panel, d.width / 2 - 0.085, 1.08, side * 0.034, 0.034, 0.28, 0.025, '#452e25', 0.009)
      handle.userData = { zone, surface: 'brass' }
      insets.push(inset)
      handles.push(handle)
    }
    updates.push(() => {
      // Clip the leaf at the pocket. The hardware travels rigidly behind the jamb.
      const width = d.alongX ? d.bounds.width : d.bounds.depth
      panel.visible = width > 0
      if (!panel.visible) return
      const edge = width - d.width / 2
      slab.scale.x = width
      slab.position.x = (width - d.width) / 2
      const exposed = Math.min(d.width - 0.18, width - 0.09)
      for (const inset of insets) {
        inset.visible = exposed > 0
        if (!inset.visible) continue
        inset.scale.x = exposed
        inset.position.x = edge - 0.09 - exposed / 2
      }
      for (const handle of handles) {
        handle.position.x = edge - 0.085
        handle.visible = width > 0.068
      }
    })
  }
  for (const obj of plan.objects) {
    const group = new T.Group()
    group.name = obj.id
    group.position.set(obj.at[0], obj.base ?? 0, obj.at[1])
    group.rotation.y = (-(obj.yaw ?? 0) * Math.PI) / 180
    group.userData.zone = plan.rooms.find((r) => inside(obj.at, r))?.id
    group.userData.furniture = obj.id
    group.userData.surface = obj.type === 'sofa' ? 'fabric' : obj.type === 'lamp' ? 'brass' : 'wood'
    if (obj.type === 'sofa' || obj.type === 'cabinet' || world.devices.stations.has(obj.id))
      group.userData.loftId = obj.id
    updates.push(() => group.position.set(obj.at[0], obj.base ?? 0, obj.at[1]))
    scene.add(group)
    const [w, h, d] = obj.size,
      color = obj.color ?? '#835d41'
    const wood = '#593f30'
    if (obj.type === 'lamp') {
      group.userData.loftId = obj.id
      const brass = '#886238',
        top = h * 0.82
      const lamp = new T.PointLight('#ffbb75', 0, 4)
      lamp.position.y = h * 0.78
      group.add(lamp)
      const shade = new T.Mesh(
        new T.CylinderGeometry(0.35, 0.5, 1, 32, 1, true),
        new T.MeshStandardMaterial({
          color: obj.color ?? '#fff1d2',
          emissive: '#ffbc6c',
          side: T.DoubleSide,
        }),
      )
      shade.scale.set(w, h * 0.36, d)
      shade.position.y = top
      group.add(shade)
      box(group, 0, h * 0.014, 0, w * 0.64, h * 0.028, d * 0.64, brass, 0.02)
      box(group, 0, h * 0.38, 0, w * 0.065, h * 0.76, d * 0.065, brass, 0.008)
      updates.push(() => {
        const on = world.lamps.get(obj.id)
        lamp.intensity = on ? 5 : 0
        shade.material.emissiveIntensity = on ? 2 : 0
      })
    } else if (obj.type === 'sofa') {
      const arm = Math.min(0.14, w * 0.135)
      box(group, 0, h * 0.225, 0, w, h * 0.28, d, color, 0.037)
      box(group, 0, h * 0.08, 0, w * 0.91, h * 0.16, d * 0.87, wood)
      for (const side of [-1, 1])
        box(group, (side * (w - arm)) / 2, h * 0.45, 0, arm, h * 0.56, d, color, 0.055)
      const n = Math.max(1, Math.min(5, Math.round(w / 0.85))),
        step = (w - arm * 2) / n
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) * 0.5) * step
        box(group, x, h * 0.42, d * 0.096, step * 0.99, h * 0.18, d * 0.8, color, 0.055)
        box(group, x, h * 0.68, -d * 0.385, step * 0.99, h * 0.64, d * 0.21, color, 0.075).rotation.x = -0.06
      }
    } else if (obj.type === 'table') {
      const thick = Math.min(h * 0.12, 0.06),
        leg = Math.min(0.064, w * 0.14, d * 0.14)
      box(group, 0, h - thick / 2, 0, w, thick, d, color, 0.015)
      for (const x of [-1, 1])
        for (const z of [-1, 1])
          box(group, x * w * 0.43, (h - thick) / 2, z * d * 0.4, leg, h - thick, leg, wood, 0.007)
    } else if (obj.type === 'stairs') {
      const count = steps(obj)
      for (let i = 0; i < count; i++) {
        const y = ((i + 1) * h) / count,
          z = d * (0.5 - (i + 0.5) / count)
        box(group, 0, y / 2, z, w - 0.016, y, d / count, color)
        box(group, 0, y - 0.012, z, w, 0.024, d / count + 0.012, wood, 0.004)
        box(group, 0, y - 0.021, z + d / count / 2 + 0.007, w * 0.84, 0.007, 0.004, '#deaa61')
      }
      if (obj.railings) {
        for (const s of [-1, 1]) {
          const x = s * (w / 2 - 0.039)
          for (let i = 0; i < count; i++) {
            const y = (h * (i + 1)) / count,
              z = d * (0.5 - (i + 0.5) / count)
            box(group, x, y + 0.44, z, 0.027, 0.88, 0.027, '#39302c')
            box(group, x, y + 0.036, z, 0.05, 0.072, 0.05, '#b58748')
          }
          for (const [a, thickness, color] of [
            [0.84, 0.058, '#704128'],
            [0.776, 0.028, '#443a31'],
          ] as const) {
            const bar = box(
              group,
              x,
              h * 0.5 + a + h / (2 * count),
              0,
              0.072,
              thickness,
              Math.hypot(h, d),
              color,
              0.008,
            )
            bar.rotation.x = Math.atan2(h, d)
          }
        }
      }
    } else if (obj.type === 'cabinet') {
      const row = world.drawers.find((c) => c.id === obj.id)!
      for (const sign of [-1, 1]) {
        box(group, sign * (w / 2 - 0.018), h / 2, 0, 0.036, h, d, color)
        box(group, 0, sign * (h / 2 - 0.018) + h / 2, 0, w, 0.036, d, color)
      }
      box(group, 0, h * 0.3, 0, w - 0.07, h * 0.5, d - 0.02, wood)
      box(group, 0, h * 0.5, -d * 0.48, w - 0.07, h, 0.022, wood)
      for (const frac of [0.17, 0.41])
        box(group, 0, h * frac, 0.5 * d, w - 0.07, h * 0.225, 0.022, color, 0.008)
      const tray = new T.Group()
      group.add(tray)
      updates.push(() => {
        tray.position.z = d * 0.74 * row.progress ** 2 * (3 - 2 * row.progress)
      })
      box(tray, 0, h * 0.745, d * 0.5, w - 0.075, h * 0.355, 0.028, color, 0.009)
      box(tray, 0, h * 0.76, d * 0.5 + 0.03, w * 0.23, 0.027, 0.05, '#b68645', 0.009)
      box(tray, 0, h * 0.595, 0, w - 0.08, 0.025, d - 0.06, '#38291f')
      for (const sign of [-1, 1])
        box(tray, sign * (w * 0.5 - 0.053), h * 0.73, 0, 0.02, h * 0.28, d - 0.05, wood)
      box(tray, 0, h * 0.73, -d * 0.43, w - 0.09, h * 0.28, 0.018, wood)
      for (let j = 0; j < 4; j++)
        box(
          tray,
          -w * 0.16 + j * 0.009,
          h * 0.595 + 0.024 + j * 0.012,
          d * 0.17,
          w * 0.33,
          0.012,
          d * 0.42,
          j % 2 ? '#e6d9c2' : '#796152',
          0.004,
        ).rotation.y = (j - 2) * 0.018
      for (let j = 0; j < 5; j++)
        box(
          tray,
          w * (0.1 + j * 0.04),
          h * 0.63,
          d * 0.17,
          0.014,
          0.014,
          d * 0.42,
          ['#cf8935', '#446a62', '#b84732'][j % 3],
          0.005,
        ).rotation.y = (j - 2) * 0.067
    } else if (obj.type === 'shelf') {
      const thick = Math.min(0.036, w * 0.1, h * 0.05, d * 0.15)
      for (const side of [-1, 1]) box(group, (side * (w - thick)) / 2, h / 2, 0, thick, h, d, color)
      box(group, 0, h / 2, -d / 2 + thick / 2, w - 2 * thick, h, thick, wood)
      const n = Math.min(12, Math.max(1, Math.round(h / 0.36)))
      for (let i = 0; i <= n; i++)
        box(group, 0, thick / 2 + ((h - thick) * i) / n, 0, w - thick * 2, thick, d, color)
    } else box(group, 0, h / 2, 0, w, h, d, color, 0.012)
  }
  const props = new Map<string, T.Group>()
  const atlas = world.props.some((p) => p.kind !== 'crate' && p.kind !== 'box') ? propAtlas() : undefined
  for (const p of world.props) {
    const group = makeProp(p, atlas)
    props.set(p.id, group)
    scene.add(group)
    updates.push(() => {
      group.userData.pickThrough = world.player.held === p
      if (!group.userData.pickThrough) {
        group.position.set(p.x, p.y, p.z)
        group.quaternion.fromArray(p.rotation)
      }
    })
  }
  batchStatic(scene)
  const animate = decorate(scene, world)
  function sync() {
    for (const update of updates) update()
  }
  sync()
  return { scene, sync, props, animate }
}

// Three r186 caches the physical shading lookup globally. Its dispose
// listeners keep each WebGLTextures instance (and canvas) alive after a
// renderer is removed. Release before material properties are discarded.
// Other renderers lazily re-upload this small lookup on their next draw.
export function releaseLighting(scene: T.Scene, renderer: T.WebGLRenderer) {
  let lookup: T.Texture | undefined
  scene.traverse((node) => {
    if (lookup || !(node instanceof T.Mesh)) return
    for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!(material instanceof T.MeshStandardMaterial)) continue
      const state = renderer.properties.get(material) as { uniforms?: { dfgLUT?: { value?: T.Texture } } }
      const candidate = state?.uniforms?.dfgLUT?.value
      if (candidate?.name === 'DFG_LUT' && candidate instanceof T.DataTexture) {
        lookup = candidate
        break
      }
    }
  })
  lookup?.dispose()
}

export function release(scene: T.Scene) {
  const resources = new Set<{ dispose(): void }>()
  scene.traverse((o) => {
    if (o instanceof T.DirectionalLight || o instanceof T.PointLight || o instanceof T.SpotLight)
      resources.add(o.shadow)
    if (!(o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Points)) return
    if (o instanceof T.InstancedMesh) resources.add(o)
    resources.add(o.geometry)
    for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
      resources.add(mat)
      for (const value of Object.values(mat)) if (value instanceof T.Texture) resources.add(value)
    }
  })
  for (const item of resources) item.dispose()
  scene.clear()
}
