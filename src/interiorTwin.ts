import * as T from 'three'
import type { DigitalTwin } from './twin.js'
import type { DevicePlugin } from './devices.js'
import type { XZ } from './types.js'

/** Bind only explicit IDs. Never translate an incoming event into an outbound real command. */
export function interiorTwin(
  twin: DigitalTwin,
  config: {
    lights: string[]
    curtains?: Record<string, string>
    tv?: string
    robot?: string
  },
): DevicePlugin {
  return ({ world, scene }) => {
    const shade: ((dt: number) => void)[] = []
    for (const [winId, curtain] of Object.entries(config.curtains ?? {})) {
      const root = scene.getObjectByName(winId)
      const def = world.plan.windows?.find((w) => w.id === winId)
      if (!root || !def) continue
      for (const node of root.children) {
        if (!(node instanceof T.Mesh) || !node.userData.drape) continue
        // Keep the outside selvage still. Increase width at the inside edge and preserve folds.
        const pos = node.geometry.getAttribute('position'),
          uv = node.geometry.getAttribute('uv')
        const original = new Float32Array(pos.array)
        const sign = Math.sign(pos.getX(0))
        let prev = NaN
        const travel = def.width * 0.5 - Math.min(def.width * 0.173, 0.44) + 0.108
        shade.push(() => {
          const opened = twin.read(curtain)?.position ?? 100
          if (opened === prev) return
          prev = opened
          for (let i = 0; i < pos.count; i++)
            pos.setX(i, original[3 * i] - sign * travel * (1 - opened / 100) * uv.getX(i))
          pos.needsUpdate = true
          node.geometry.computeVertexNormals()
          node.geometry.computeBoundingSphere()
          node.material.opacity = 0.79 + 0.002 * (100 - opened)
        })
      }
    }
    for (const id of config.lights) {
      const root = scene.getObjectByName(id)
      const lamp = root?.children.find((n) => n instanceof T.PointLight) as T.PointLight | undefined
      if (!lamp || !root) continue
      const materials = root.children
        .filter((n) => n instanceof T.Mesh && n.material?.emissive?.getHex())
        .map((n) => (n as T.Mesh).material as T.MeshStandardMaterial)
      let level = world.lamps.get(id) ? 1 : 0
      const color = new T.Color()
      shade.push((dt) => {
        const state = twin.read(id)
        if (!state) return
        const on = !!state.on && state.available !== false
        if (world.lamps.get(id) !== on) {
          world.lamps.set(id, on)
          world.dirty()
        }
        level = T.MathUtils.damp(level, on ? (state.brightness ?? 100) / 100 : 0, 10, dt)
        if (level < 0.0005) level = 0
        const warm = 1 - T.MathUtils.clamp(((state.kelvin ?? 2700) - 2000) / 4500, 0, 1)
        color.setRGB(1, 1 - 0.58 * warm, 1 - 0.87 * warm)
        if (state.color) color.multiply(lamp.color.set(state.color))
        lamp.color.copy(color)
        lamp.intensity =
          Math.min(2.1, (world.plan.objects.find((o) => o.id === id)?.size[1] ?? 1.7) * 0.87) * level
        for (const m of materials) {
          m.emissive.copy(color)
          m.emissiveIntensity = 0.9 * level
        }
      })
    }
    if (config.robot) {
      const base = new T.Group()
      const plastic = new T.MeshStandardMaterial({ color: 0xe9e5db, roughness: 0.36 })
      const rubber = new T.MeshStandardMaterial({ color: 0x262528, roughness: 0.62 })
      const led = new T.MeshBasicMaterial({ color: '#78e8cf' })
      function part(radius: number, height: number, y: number, material: T.Material, x = 0, z = 0) {
        const mesh = new T.Mesh(new T.CylinderGeometry(radius, radius, height, 40), material)
        mesh.position.set(x, y, z)
        mesh.userData.pickThrough = true
        base.add(mesh)
      }
      part(0.167, 0.052, 0.034, rubber)
      part(0.174, 0.048, 0.077, plastic)
      part(0.045, 0.018, 0.11, rubber, 0, -0.055)
      part(0.044, 0.008, 0.123, plastic, 0, -0.055)
      part(0.009, 0.002, 0.102, led, 0, 0.081)
      scene.add(base)
      let last: XZ | undefined
      shade.push(() => {
        const state = twin.read(config.robot!)
        const at = state?.at
        base.visible = !!at && state?.available !== false
        if (!at) return
        if (last && Math.hypot(last[0] - at[0], last[1] - at[1]) > 0.001)
          base.rotation.y = Math.atan2(at[0] - last[0], at[1] - last[1])
        last = at
        base.position.set(at[0], world.floorAt(...at), at[1])
        led.color.set(state?.on ? '#76efff' : '#e7a24f')
      })
    }
    return {
      step(dt) {
        const s = config.tv && world.devices.stations.get(config.tv)
        if (s) {
          const state = twin.read(config.tv!)
          if (state) s.active = !!state.on && state.available !== false
        }
        for (const fn of shade) fn(dt)
      },
    }
  }
}
