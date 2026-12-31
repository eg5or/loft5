import * as T from 'three'
import { inside } from './layout.js'
import type { World } from './world.js'
type Door = World['doors'][number]
type Span = [number, number]
type Sight = Map<string, Span[]>
const turn = 2 * Math.PI
const pad = 0.115
const all: Span = [-Math.PI, Math.PI]

// The eye and its planar floor reflection have the same horizontal coordinates.
// Split at ±π rather than rejecting a portal that straddles the angle seam.
function aperture(d: Door, x: number, z: number): Span[] {
  const dx = d.at[0] - x,
    dz = d.at[1] - z,
    extent = d.width / 2 + pad
  if (Math.abs(d.alongX ? dz : dx) < pad) return [all]
  const a = Math.atan2(dz - (d.alongX ? 0 : extent), dx - (d.alongX ? extent : 0))
  const b = Math.atan2(dz + (d.alongX ? 0 : extent), dx + (d.alongX ? extent : 0))
  const lo = Math.min(a, b),
    hi = Math.max(a, b)
  return hi - lo > Math.PI
    ? [
        [-Math.PI, lo],
        [hi, Math.PI],
      ]
    : [[lo, hi]]
}

export function portalMask(world: World) {
  const links = new Map<string, Door[]>(world.plan.rooms.map((r) => [r.id, []]))
  for (const d of world.doors) for (const id of d.between) links.get(id)!.push(d)
  return (x: number, z: number) => {
    const windows: Sight = new Map()
    const queue: { id: string; span: Span }[] = []
    function visit(id: string, span: Span) {
      const old = windows.get(id) ?? []
      if (old.some(([a, b]) => a <= span[0] && b >= span[1])) return
      old.push(span)
      windows.set(id, old)
      queue.push({ id, span })
    }
    for (const r of world.plan.rooms) {
      if (inside([x, z], r, -pad, -pad)) visit(r.id, all)
    }
    const apertures = new Map<Door, Span[]>()
    // Degenerate camera placement or a huge cyclic graph must fail open.
    if (!queue.length) return null
    for (let i = 0; i < queue.length; i++) {
      if (i > world.plan.rooms.length * 12) return null
      const {
        id,
        span: [lo, hi],
      } = queue[i]
      for (const d of links.get(id)!) {
        if (!d.open && d.progress <= 0) continue
        const other = d.between[0] === id ? d.between[1] : d.between[0]
        let spans = apertures.get(d)
        if (!spans) apertures.set(d, (spans = aperture(d, x, z)))
        for (const [a, b] of spans) {
          if (b < lo || a > hi) continue
          visit(other, [Math.max(lo, a), Math.min(hi, b)])
        }
      }
    }
    return windows
  }
}
function meets(spans: Span[], x: number, z: number, r: number) {
  if (spans[0] === all) return true
  const d = Math.hypot(x, z)
  if (d <= r) return true
  const angle = Math.atan2(z, x),
    width = Math.asin(r / d)
  return spans.some(([a, b]) => {
    const off = Math.abs(angle - (a + b) * 0.5)
    return Math.min(off, turn - off) <= (b - a) * 0.5 + width + 0.025
  })
}

// Only hide closed furniture roots during the draw. Never touch shell surfaces,
// lights, animation state, picking, player meshes or user visibility overrides.
export function roomDraw(scene: T.Scene, world: World) {
  const classify = portalMask(world)
  const byId = new Map(world.plan.objects.map((o) => [o.id, o]))
  const nodes = scene.children.flatMap((group) => {
    const o = byId.get(group.userData.furniture)
    if (!o || o.type === 'lamp' || o.type === 'stairs' || o.climbable) return []
    let hasLight = false
    group.traverse((n) => {
      if (n instanceof T.Light) hasLight = true
    })
    if (hasLight) return []
    const b = new T.Box3().setFromObject(group)
    const { x, z } = group.position
    const w = Math.max(o.size[0] * 0.5, b.max.x - x, x - b.min.x)
    const h = Math.max(o.size[2] * 0.5, b.max.z - z, z - b.min.z)
    const extend = o.type === 'cabinet' || o.asset === 'appliance.fridge' ? Math.max(...o.size) : 0
    return [{ group, r: Math.hypot(w, h) + pad + extend, hidden: false }]
  })
  const muted: T.Object3D[] = []
  const lights = scene.children.filter((o): o is T.DirectionalLight => o instanceof T.DirectionalLight)
  let lastX = Infinity,
    lastZ = Infinity,
    opened = '',
    revision = -1
  let count = 0
  function begin(eye: T.Vector3) {
    count = 0
    // A shadow refresh sees every caster, including a chair behind the eye.
    if (
      world.plan.rooms.length < 2 ||
      !nodes.length ||
      lights.some((l) => l.castShadow && l.shadow.needsUpdate)
    )
      return
    const { x, z } = eye
    let state = ''
    for (const d of world.doors) state += d.progress > 0 || d.open ? '1' : '0'
    if (Math.hypot(lastX - x, lastZ - z) > 0.025 || opened !== state || world.revision !== revision) {
      lastX = x
      lastZ = z
      opened = state
      revision = world.revision
      const windows = classify(x, z)
      for (const n of nodes) {
        const p = n.group.position
        const zone = world.plan.rooms.find((r) => inside([p.x, p.z], r))?.id
        const spans = zone && windows ? windows.get(zone) : null
        const hide = spans !== null && (!spans || !meets(spans, p.x - x, p.z - z, n.r))
        n.hidden = hide
      }
    }
    for (const n of nodes)
      if (n.hidden && n.group.visible) {
        muted.push(n.group)
        n.group.visible = false
      }
    count = muted.length
  }
  function end() {
    for (const m of muted) m.visible = true
    muted.length = 0
  }
  return {
    begin,
    end,
    get count() {
      return count
    },
  }
}
