import { MathUtils as M } from 'three'

// One contact interval shared by head bob, foot placement and audio.
export function stepLength(speed: number) {
  return 0.646 + 0.072 * M.smoothstep(speed, 1.72, 3.38)
}

// Adapted from the workshop's movement solver. Use distance actually covered
// (after collision) so walking into a wall never makes the camera bounce.
export function headMotion() {
  let phase = 0,
    load = 0,
    lean = 0,
    nod = 0
  const pose = { height: 0, roll: 0, pitch: 0 }
  return (dt: number, distance: number, lateral: number, reduced: boolean) => {
    const speed = dt > 0 ? distance / dt : 0
    const run = M.smoothstep(speed, 1.72, 3.38)
    const stride = M.smoothstep(speed, 0.03, 1.45)
    phase += (distance * Math.PI * 2) / stepLength(speed)
    load = M.damp(load, stride, 16, dt)
    lean = M.damp(lean, M.clamp(lateral / 2.5, -1, 1) * stride, 9.5, dt)
    const contact = Math.cos(phase)
    pose.height = load * (0.013 + 0.009 * run) * (-contact + 0.145 * Math.sin(phase * 2))
    pose.roll = load * Math.sin(phase * 0.5) * (0.0038 + 0.0032 * run) - lean * 0.006
    nod = M.damp(nod, load * (0.00185 + 0.00135 * run) * Math.sin(phase - 0.42), 24, dt)
    pose.pitch = nod
    if (reduced || (!stride && load < 0.00004 && Math.abs(lean) < 0.00004 && Math.abs(nod) < 8e-7)) {
      load = lean = nod = pose.height = pose.pitch = pose.roll = 0
    }
    return pose
  }
}

// Set a pixel budget before allocating the first full-size frame buffer.
// Keep aspect ratio for both portrait and landscape screens.
export function renderScale(
  width: number,
  height: number,
  dpr: number,
  touch: boolean,
  hardware: number,
  native = false,
) {
  const long = Math.max(width, height),
    short = Math.min(width, height)
  const mul = native && !touch ? 2 : 1
  return Math.min(
    dpr,
    hardware / long,
    (touch ? 1280 : 1920 * mul) / long,
    (touch ? 720 : 1080 * mul) / short,
  )
}

// Accumulate deadlines, avoiding a long backlog on wake.
export function frameClock() {
  let next = 0
  return (now: number, active: boolean) => {
    if (active) {
      next = 0
      return true
    }
    if (now + 0.8 < next) return false
    const step = 1000 / 30
    next = (next === 0 || now - next > step ? now : next) + step
    return true
  }
}
