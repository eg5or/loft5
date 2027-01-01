import type {roomDraw} from './portals.js'
import * as T from 'three'
import { lightDust, roomShadow } from './atmosphere.js'
import { cityAtlas } from './atmosphere-sky.js'
import { inside } from './layout.js'
import { measurePane } from './effects-bake.js'
import { ambience, glazing, skyAt, skyUniforms } from './effects-weather.js'
import { optics } from './effects-post.js'
import { looseContacts } from './effects-contact.js'
import { zoneCache } from './effects-zones.js'
import type { Quality } from './types.js'
import type { World } from './world.js'

export interface EffectSettings {
  hour: number
  weather: 'clear' | 'rain' | 'snow'
  quality: Quality
  muted: boolean
  exposure: boolean
  bloom: boolean
  volume: boolean
  reflections: boolean
  pbr?: boolean
  contacts?: boolean
  indirect?: boolean
}

export function createEffects(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: T.PerspectiveCamera,
  world: World,
  finishPack?: import('./pack-finishes.js').FinishPack,
) {
  const post = optics(renderer, scene, camera)
  const audio = ambience(),
    sky = skyUniforms()
  const contacts = looseContacts(scene, world)
  const dayLights: Array<{ lamp: T.PointLight; intensity: number }> = []
  let previousHour = NaN,
    previousRevision = -1
  let previousWeather: EffectSettings['weather'] | undefined, light: ReturnType<typeof skyAt>
  const sunRay = new T.Color('#ffdea4'),
    upper = new T.Color('#f6f7ff'),
    lower = new T.Color('#d7b597')
  const floors: T.Mesh[] = []
  const hemispheres: T.HemisphereLight[] = [],
    suns: T.DirectionalLight[] = []
  const switches = {
    loftPBR: { value: true },
    loftContacts: { value: true },
    loftIndirect: { value: true },
    loftVolume: { value: true },
    loftReflection: { value: true },
  }
  const zones = zoneCache(world, { ...switches, ...sky, ...post.reflection }, finishPack)
  const { panes } = zones
  const restore: Array<() => void> = []
  const rooms = new Map(world.plan.rooms.map((room) => [room.id, room]))
  let elapsed = 0,
    delta = 0,
    started = false,
    disposed = false
  const residence = world.plan.style === 'residence'
  let dust: ReturnType<typeof lightDust> | undefined
  let sunlight: ReturnType<typeof roomShadow> | undefined
  let city: T.DataTexture | undefined
  let previousZone = 0
  let config: EffectSettings
  function collect(node: T.Object3D, zone?: string, surface?: string, item?: string) {
    if (node.userData.loftBody || node.userData.pickThrough) return
    zone = node.userData.zone ?? zone
    surface = node.userData.surface ?? surface
    item = node.userData.furniture ?? item
    if (node instanceof T.PointLight && (item || node.userData.loftCandle))
      zones.lights.push({ lamp: node, distance: 0 })
    if (node instanceof T.PointLight && node.userData.loftDay)
      dayLights.push({ lamp: node, intensity: node.intensity })
    if (node instanceof T.HemisphereLight) hemispheres.push(node)
    if (node instanceof T.DirectionalLight) suns.push(node)
    if (node instanceof T.Mesh) {
      const room = zone && rooms.get(zone)
      if (residence && room && surface && surface !== 'glass') node.receiveShadow = true
      if (surface === 'floor') floors.push(node)
      if (room && surface && surface !== 'glass') zones.register(node, room, surface, item)
      if (node.userData.surface === 'glass' && room) {
        const pane = measurePane(node)
        panes.push({ pane, room })
        const previous = node.material,
          glass = glazing(pane, sky, (city ??= cityAtlas(world.plan.seed)))
        node.material = glass
        restore.push(() => {
          node.material = previous
          glass.dispose()
        })
      }
    }
    for (const child of node.children) collect(child, zone, surface, item)
  }
  const right = new T.Vector3(),
    difference = new T.Vector3()
  function update(dt: number, settings: EffectSettings) {
    if (disposed) return
    if (!started) {
      scene.updateMatrixWorld(true)
      collect(scene)
      if (panes.length) {
        dust = lightDust(scene, panes, sky)
        if (residence && suns[0] && !suns[0].castShadow && renderer.shadowMap)
          sunlight = roomShadow(renderer, suns[0], world, settings.quality)
      }
      started = true
    }
    config = settings
    delta = Math.max(0, Math.min(0.25, dt))
    elapsed += delta
    if (previousHour !== config.hour || previousWeather !== config.weather)
      light = skyAt(config.hour, config.weather)
    sky.loftClock.value = elapsed
    sky.loftSky.value.copy(light.sky)
    sky.loftSun.value.copy(light.direction)
    sky.loftDay.value = light.day
    sky.loftTint.value.copy(light.tint)
    sky.loftBeam.value = light.beam
    sky.loftWeather.value = config.weather === 'clear' ? 0 : config.weather === 'rain' ? 1 : 2
    switches.loftContacts.value = settings.contacts !== false
    switches.loftPBR.value = settings.pbr !== false
    switches.loftIndirect.value = settings.indirect !== false
    switches.loftVolume.value = settings.volume
    switches.loftReflection.value = settings.reflections
    zones.update(camera.position, light.direction, settings)
    sunlight?.update(camera.position)
    dust?.update(camera.position, settings.volume, settings.quality)
    contacts?.update(switches.loftContacts.value, light)
    for (const { lamp, intensity } of dayLights) lamp.intensity = intensity * (0.065 + light.light * 0.435)
    for (const sun of suns) {
      const pos = sun.target.position
      sun.position.copy(pos).addScaledVector(light.direction, 10)
      sun.color.copy(light.tint)
      sun.intensity = light.beam * (residence ? 4.7 : 2.15)
      if (residence) sun.color.lerp(sunRay, 0.55)
      if (
        sun.castShadow &&
        (previousHour !== config.hour ||
          previousRevision !== world.revision ||
          previousZone !== (scene.userData.zoneRevision ?? 0))
      ) {
        sun.target.updateMatrixWorld()
        sun.shadow.needsUpdate = true
      }
    }
    previousZone = scene.userData.zoneRevision ?? 0
    previousHour = config.hour
    previousWeather = config.weather
    previousRevision = world.revision
    for (const hemi of hemispheres) {
      hemi.color.set('#9eb9ec').lerp(upper, light.day)
      hemi.groundColor.set('#b69c89').lerp(lower, light.day)
      hemi.intensity = residence ? 0.38 + 0.374 * light.light : 0.39 + 0.81 * light.light
    }
    let distance = Infinity,
      side = 0
    right.set(1, 0, 0).applyQuaternion(camera.quaternion)
    for (const { pane, room } of panes) {
      difference.subVectors(pane.center, camera.position)
      const reach = difference.length() + (inside([camera.position.x, camera.position.z], room) ? 0 : 7)
      if (reach < distance) {
        distance = reach
        side = difference.normalize().dot(right)
      }
    }
    audio.update(config, distance, side)
  }
  function render(visibility?:ReturnType<typeof roomDraw>) {
    if (!disposed && started) post.render(delta,config,floors,visibility)
  }
  function dispose() {
    if (disposed) return
    disposed = true
    contacts?.dispose()
    dust?.dispose()
    sunlight?.dispose()
    city?.dispose()
    zones.clear()
    for (const undo of restore) undo()
    audio.dispose()
    post.dispose()
  }
  function unlock() {
    if (panes.length) audio.unlock()
  }
  return { update, render, dispose, unlock, pause: audio.pause }
}
