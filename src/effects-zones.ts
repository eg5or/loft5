import * as T from 'three'
import { finishTile, type FinishPack } from './pack-finishes.js'
import { bakeZone, patinaMap, finishes, type Finish, type Aperture } from './effects-bake.js'
import { prepareSurface } from './effects-surface.js'
import { inside } from './layout.js'
import type { EffectSettings } from './effects.js'
import type { World } from './world.js'
import type { Room } from './types.js'

export const budgets = {
  low: { rooms: 3, density: 16, detail: 128 },
  medium: { rooms: 4, density: 24, detail: 192 },
  high: { rooms: 7, density: 36, detail: 192 },
}

/** First warm the room containing the eye, then open doorways, then nearby
 * closed rooms. Do not warm unrelated rooms on the opposite side of a wall. */
export function warmRooms(world: World, eye: T.Vector3, count: number) {
  const root = world.plan.rooms.find((room) => inside([eye.x, eye.z], room))
  const ready = new Set<string>()
  if (!root) return ready
  ready.add(root.id)
  const linked = new Map<string, number>()
  for (const id of ready) {
    for (const door of world.doors) {
      if (!door.between.includes(id)) continue
      const next = door.between[0] === id ? door.between[1] : door.between[0]
      if (ready.has(next)) continue
      const distance = Math.hypot(door.at[0] - eye.x, door.at[1] - eye.z)
      if (door.open || door.progress > 0 || distance < 3.5) {
        const price = distance + (door.open || door.progress > 0 ? 0 : 50)
        linked.set(next, Math.min(linked.get(next) ?? Infinity, price))
      }
    }
    const best = [...linked].sort((a, b) => a[1] - b[1])[0]
    if (best && ready.size < count) {
      ready.add(best[0])
      linked.delete(best[0])
    }
  }
  return ready
}

interface Surface {
  mesh: T.Mesh
  kind: Finish
  room: Room
  object?: string
}

/** Keep only a small working set of per-room maps. Materials shared by two rooms
 * in the source scene cannot share an irradiance uniform. Clone once per room,
 * surface and source material. The original remains owned by release(scene). */
export function zoneCache(world: World, shared: Record<string, T.IUniform>, pack?: FinishPack) {
  const surfaces: Surface[] = []
  let patina: T.DataTexture | undefined
  const resources = new Map<Finish, T.IUniform<T.DataTexture>>()
  const tiles = new Map<string, T.DataTexture>()
  const lights: Array<{ lamp: T.PointLight; distance: number }> = []
  const panes: Array<{ pane: Aperture; room: Room }> = []
  const items = new Map(world.plan.objects.map((item) => [item.id, item.at]))
  const active = new Map<string, ReturnType<typeof load>>()
  const point = new T.Vector3()
  let budget = budgets.medium
  let revision = world.revision

  function register(mesh: T.Mesh, room: Room, name: string, object?: string) {
    if (!(mesh.material instanceof T.MeshStandardMaterial) || !Object.hasOwn(finishes, name)) return
    const shade = mesh.material.emissive.getHex() !== 0
    const kind: Finish = shade ? 'fabric' : (mesh.material.userData.finish?.pattern ?? (name as Finish))
    surfaces.push({ mesh, room, kind, object })
  }

  function tileSize(finish: Finish) {
    return finish === 'floor' ? (budget.detail === 128 ? 252 : 360) : budget.detail
  }
  function tile(finish: Finish) {
    const n = tileSize(finish)
    const key = finish + '/' + n
    if (!tiles.has(key)) tiles.set(key, finishTile(finish, n, pack))
    return tiles.get(key)!
  }
  function load(room: Room) {
    const objects = world.plan.objects.filter((item) => inside(item.at, room))
    const windows = panes.filter((w) => w.room === room).map((w) => w.pane)
    let density = budget.density
    let field = bakeZone(room, objects, windows, density)
    const window = new T.Vector4(0, 0, 0, 0),
      direction = new T.Vector4(0, 0, 0, 0)
    const bounce = new T.Color(room.wall ?? '#e9e3da')
      .lerp(new T.Color(room.floor ?? '#947052'), 0.26)
      .lerp(new T.Color(1, 1, 1), 0.43)
    const zone = {
      loftScale: { value: world.plan.style === 'residence' ? 0.79 : 1 },
      loftCeiling: { value: world.plan.height },
      loftRoom: { value: new T.Vector4(...room.at, ...room.size) },
      loftField: { value: field.texture },
      loftReturn: { value: bounce },
      loftWindow: { value: window },
      loftInward: { value: direction },
    }
    const materials = new Map<string, T.MeshStandardMaterial>()
    const original = new Map<T.Mesh, T.MeshStandardMaterial>()
    for (const surface of surfaces) {
      if (room !== surface.room) continue
      const { mesh, kind } = surface
      const finish = kind === 'floor' && room.floorType && room.floorType !== 'wood' ? room.floorType : kind
      const base = mesh.material as T.MeshStandardMaterial
      original.set(mesh, base)
      const key = base.uuid + '/' + finish
      if (!materials.has(key)) {
        const material = base.clone()
        if (!resources.has(finish)) resources.set(finish, { value: tile(finish) })
        const loftDetail = resources.get(finish)!
        prepareSurface(material, finish, kind === 'floor', {
          ...shared,
          ...zone,
          loftDetail,
          loftPatina: { value: (patina ??= patinaMap()) },
        })
        materials.set(key, material)
      }
      mesh.material = materials.get(key)!
    }
    function update(sun: T.Vector3) {
      if (density !== budget.density) {
        field.texture.dispose()
        density = budget.density
        field = bakeZone(room, objects, windows, density)
        zone.loftField.value = field.texture
      }
      field.relight(world.lamps)
      // Budget one analytic shaft for the strongest opening. All panes still
      // contribute to the irradiance field and the mirrored view.
      let best = -Infinity
      for (const pane of windows) {
        const score = pane.width * pane.height * -sun.dot(pane.normal)
        if (score <= best) continue
        best = score
        window.set(...pane.center.toArray(), pane.width / 2)
        direction.set(...pane.normal.toArray(), pane.height / 2)
      }
    }
    function unload() {
      for (const [mesh, material] of original) {
        material.emissiveIntensity = (mesh.material as T.MeshStandardMaterial).emissiveIntensity
        mesh.material = material
      }
      for (const material of materials.values()) material.dispose()
      field.texture.dispose()
    }
    return { update, unload }
  }

  function clear() {
    for (const zone of active.values()) zone.unload()
    active.clear()
    for (const { value } of resources.values()) value.dispose()
    resources.clear()
    patina?.dispose()
    patina = undefined
    tiles.clear()
  }
  function update(eye: T.Vector3, sun: T.Vector3, settings: EffectSettings) {
    budget = budgets[settings.quality]
    // Keep shader programs and the uniforms already bound to them. Upload
    // at most one replacement tile each frame as the quality tier changes.
    for (const [kind, uniform] of resources) {
      if (uniform.value.image.width === tileSize(kind)) continue
      uniform.value.dispose()
      uniform.value = tile(kind)
      break
    }
    if (revision !== world.revision) {
      revision = world.revision
      for (const obj of world.plan.objects) {
        if (obj.at === items.get(obj.id)) continue
        items.set(obj.id, obj.at)
        const target = world.plan.rooms.find((room) => inside(obj.at, room))
        if (!target) continue
        for (const surface of surfaces)
          if (surface.object === obj.id) {
            for (const { id } of [surface.room, target]) {
              active.get(id)?.unload()
              active.delete(id)
            }
            surface.room = target
          }
      }
    }
    const ready = warmRooms(world, eye, budget.rooms)
    // Keep previous rooms warm while there is space. This avoids repeated
    // work when the eye crosses a doorway or a prefetch threshold twice.
    for (const id of [...active.keys()].reverse()) {
      if (ready.size >= budget.rooms) break
      ready.add(id)
    }
    for (const [id, zone] of active)
      if (!ready.has(id)) {
        zone.unload()
        active.delete(id)
      }
    for (const id of ready) {
      if (!active.has(id)) active.set(id, load(world.plan.rooms.find((r) => r.id === id)!))
      active.get(id)!.update(sun)
    }
    // A constant three direct-light slots across quality levels avoids
    // recompiling every Three material on an adaptive quality change. More
    // distant fixtures keep their emissive shade and baked bounce.
    const current = world.plan.rooms.find((room) => inside([eye.x, eye.z], room))
    for (const source of lights) {
      source.lamp.getWorldPosition(point)
      const sameRoom = current && inside([point.x, point.z], current)
      const d2 = point.distanceToSquared(eye)
      // Reserve no extra light variants for small flames. When distant
      // they yield their slot to a fixture with a larger area of influence.
      const cost = source.lamp.userData.loftCandle ? d2 * 1.65 : d2
      source.distance = cost + (source.lamp.intensity ? 0 : 1e9) + (sameRoom ? 0 : 1e6)
    }
    lights.sort((a, b) => a.distance - b.distance)
    lights.forEach((source, i) => {
      source.lamp.visible = i < 3
    })
  }
  return { register, update, clear, panes, lights }
}
