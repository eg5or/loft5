import type { DevicePlugin, DeviceEvent } from './devices.js'
import type { XZ, Settings } from './types.js'
import type { Object3D } from 'three'

// These factories carry no external assets, network calls or global state.
// Use them separately in MountOptions.plugins. The caller owns supplied models.

export function album(limit: number, onFrame: (image: HTMLCanvasElement, index: number) => void = () => {}) {
  const frames: HTMLCanvasElement[] = []
  const plugin: DevicePlugin = () => ({
    event(e) {
      if (e.type !== 'photo' || typeof document === 'undefined') return
      const copy = document.createElement('canvas')
      copy.width = e.image.width
      copy.height = e.image.height
      copy.getContext('2d')?.drawImage(e.image, 0, 0)
      frames.push(copy)
      if (frames.length > Math.min(12, Math.max(1, Math.floor(limit || 1)))) frames.shift()
      onFrame(copy, e.count)
    },
    dispose() {
      frames.length = 0
    },
  })
  return { plugin, frames }
}

export function switchBank(controller: string, lamps: string[]): DevicePlugin {
  return ({ world }) => {
    const linked = [...new Set(lamps)].filter((id) => world.lamps.has(id))
    function apply(active: boolean) {
      for (const id of linked) if (world.lamps.get(id) !== active) world.toggle(id)
    }
    const station = world.devices.stations.get(controller)
    if (station) apply(station.active)
    return {
      event(e) {
        if (e.type === 'power' && e.id === controller) apply(e.active)
      },
    }
  }
}

export function countertop(
  vessel: string,
  onChange: (remainingML: number, capacityML: number, amountSpilledML: number) => void,
): DevicePlugin {
  return ({ world }) => {
    const t = world.devices.things.get(vessel)
    if (!t?.capacity) return {}
    let previous = -1,
      previousSpill = -1
    return {
      step() {
        const ml = Math.round(t.amount)
        const spill = Math.round(world.devices.patches.reduce((n, p) => n + p.ml, 0))
        if (previous !== ml || previousSpill !== spill) {
          previous = ml
          previousSpill = spill
          onChange(ml, t.capacity, spill)
        }
      },
    }
  }
}

export function printJob(
  printer: string,
  duration: number,
  update: (progress: number) => void,
): DevicePlugin {
  return ({ world }) => {
    const station = world.devices.stations.get(printer)
    if (station?.kind !== 'printer') return {}
    let progress = 0
    return {
      step(dt) {
        if (!station.active) return
        if (progress === 1) progress = 0
        progress = Math.min(1, progress + dt / Math.max(0.05, duration))
        station.progress = progress
        update(progress)
        if (progress === 1) world.toggle(printer)
      },
    }
  }
}

export function weatherCycle(
  schedule: { seconds: number; settings: Pick<Settings, 'weather' | 'hour'> }[],
  apply: (config: Pick<Settings, 'weather' | 'hour'>) => void,
): DevicePlugin {
  return () => {
    let i = -1,
      time = 0
    return {
      step(dt) {
        if (!schedule.length) return
        time -= dt
        if (time > 0) return
        i = (i + 1) % schedule.length
        const phase = schedule[i]
        time = Math.max(0.01, phase.seconds)
        apply({ ...phase.settings })
      },
    }
  }
}

export function milestone(
  steps: { type: DeviceEvent['type']; id: string; active?: boolean }[],
  complete: () => void,
): DevicePlugin {
  return () => {
    let index = 0
    return {
      event(e) {
        const wanted = steps[index]
        if (!wanted || wanted.type !== e.type || wanted.id !== e.id) return
        if (wanted.active !== undefined && (e.type !== 'power' || wanted.active !== e.active)) return
        if (++index === steps.length) complete()
      },
    }
  }
}

export function liftTransfer(button: string, seconds: number, arrive: () => void): DevicePlugin {
  return ({ world }) => {
    let time = 0
    return {
      event(e) {
        if (e.type === 'power' && e.id === button) time = e.active ? Math.max(0.1, seconds) : 0
      },
      step(dt) {
        if (time <= 0) return
        time -= dt
        if (time <= 0 && world.devices.stations.get(button)?.active) {
          world.toggle(button)
          queueMicrotask(arrive)
        }
      },
    }
  }
}

function pathMotion(actor: Object3D, route: XZ[], pace: number, pedestrian: boolean): DevicePlugin {
  return ({ scene, world }) => {
    if (route.length < 2 || !Number.isFinite(pace) || pace <= 0) return {}
    // Clone the hierarchy to keep scene ownership independent. Geometry and
    // materials are borrowed and removed before the main runtime releases them.
    const model = actor.clone(true)
    model.userData.pickThrough = true
    model.position.x = route[0][0]
    model.position.z = route[0][1]
    scene.add(model)
    let index = 1,
      idle = 0,
      speed = 0
    const player = world.position
    return {
      step(dt, camera) {
        if (dt <= 0) return
        const p = model.position
        model.visible = camera.position.distanceToSquared(p) < (pedestrian ? 20 ** 2 : 160 ** 2)
        if (idle > 0) {
          idle -= dt
          return
        }
        const point = route[index]
        const dx = point[0] - p.x,
          dz = point[1] - p.z,
          r = Math.hypot(dx, dz)
        if (r < 0.012) {
          index = (index + 1) % route.length
          idle = pedestrian ? 0.7 : 0
          return
        }
        const approaching = pedestrian && Math.hypot(p.x - player.x, p.z - player.z) < 0.72
        const target = approaching ? 0 : pedestrian ? Math.min(pace, Math.sqrt(4 * r)) : pace
        speed += (target - speed) * (1 - Math.exp(-dt * 7))
        const k = Math.min(r, speed * dt) / r,
          x = p.x + dx * k,
          z = p.z + dz * k
        if (
          pedestrian &&
          (!world.clear(x, z, 0.12) ||
            world.props.some(
              (q) =>
                !q.broken &&
                q !== world.player.held &&
                q.y < 0.3 &&
                Math.hypot(q.x - x, q.z - z) < 0.12 + Math.max(q.size[0], q.size[2]) / 2,
            ))
        ) {
          idle = 0.8
          speed = 0
          index = (index + route.length - 1) % route.length
          return
        }
        if (pedestrian) {
          if (Math.abs(world.floorAt(x, z) - world.floorAt(p.x, p.z)) > 0.2) return
          p.y = actor.position.y + world.floorAt(x, z)
        }
        p.x = x
        p.z = z
        const yaw = approaching ? Math.atan2(player.x - p.x, player.z - p.z) : Math.atan2(dx, dz)
        const delta = yaw - model.rotation.y
        model.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 12))
      },
      dispose() {
        model.removeFromParent()
      },
    }
  }
}

export function companion(model: Object3D, waypoints: XZ[], speed = 0.69): DevicePlugin {
  return pathMotion(model, waypoints, Math.min(speed, 2), true)
}
export function traffic(model: Object3D, waypoints: XZ[], speed = 6): DevicePlugin {
  return pathMotion(model, waypoints, speed, false)
}
