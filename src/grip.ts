import * as T from 'three'
import { fingers } from './fingers.js'
import { lengths, type wardrobe } from './garment.js'

const { clamp, lerp, smoothstep, degToRad } = T.MathUtils
const xAxis = new T.Vector3(1, 0, 0),
  up = new T.Vector3(0, 1, 0),
  forward = new T.Vector3(0, 0, -1)

export interface Held {
  kind: string
  size: readonly [number, number, number]
  /** A direct scene child with its origin at the centre, in metres. */
  object: T.Object3D
  /** Resolve the lifted prop in world space before binding the wrists. */
  constrain?: (worldPos: T.Vector3, worldRotation: T.Quaternion) => void
  examine?: number
  yaw?: number
  pitch?: number
}

// Each grip lives in the level frame of the prop. The wrist follows this
// socket, not the camera. The same contact geometry drives the final curls.
function socket(side: number) {
  const offset = new T.Vector3(),
    rotation = new T.Quaternion(),
    turn = new T.Quaternion()
  const thumb = new T.Vector3(),
    alternate = new T.Vector3()
  const neutral = new T.Quaternion()
  const grip = {
    offset,
    rotation,
    thumb,
    release: 0,
    weight: 0,
    cylinder: 0,
    handle: 0,
    shutter: 0,
    crate: false,
  }
  function fit(item: Held, angle: number, tilt: T.Quaternion, inspect: number) {
    const {
      kind,
      size: [w, h, d],
    } = item
    const c = Math.cos(angle),
      s = Math.sin(angle)
    rotation.identity()
    grip.weight = side > 0 ? 1 : smoothstep(inspect, 0.06, 0.72)
    grip.handle = grip.shutter = grip.cylinder = 0
    grip.crate = kind === 'crate' || kind === 'box'

    if (kind === 'bottle' || kind === 'mug') {
      const cup = kind === 'mug',
        radius = Math.min(w, d) * 0.5
      const centre = cup ? radius - w / 2 : 0
      grip.cylinder = radius
      offset.set(
        centre * c + side * (radius + 0.023),
        cup ? 0 : -h * (side > 0 ? 0.14 : 0.25),
        0.082 - centre * s,
      )
      thumb.set(-side * (radius + 0.016), 0.026, radius - 0.074)
      if (cup) {
        // The narrow vertical loop is on +X. Follow it through the first
        // part of a turn, unhook, then let the other hand take its weight.
        const ear = (grip.handle = smoothstep(side * c, 0.64, 0.96))
        turn.setFromAxisAngle(up, Math.atan2(side * s, side * c))
        alternate.set(side * (w * 0.5 + 0.018), -0.011, 0.093).applyQuaternion(turn)
        offset.lerp(alternate, ear)
        offset.x += side * 0.025 * 4 * ear * (1 - ear)
        rotation.slerp(turn, ear)
        thumb.lerp(alternate.set(-side * 0.035, h * 0.49, -0.083), ear)
        grip.weight = Math.max(grip.weight, ear)
      }
    } else {
      // Both palms support a large load. Project the rotated base into
      // the lateral axis so full turns don't send wrists across the body.
      if (kind !== 'book') grip.weight = 1
      const width = (Math.abs(c) * w + Math.abs(s) * d) / 2
      const z = (side * (c * d * Math.tanh(5 * s) - s * w * Math.tanh(5 * c))) / 2
      offset.set(side * (width + 0.06), -h / 2 - 0.021, 0.014 + z * 0.75)
      rotation
        .setFromAxisAngle(up, (side * Math.PI) / 2)
        .multiply(turn.setFromAxisAngle(forward, (side * Math.PI) / 2))
      if (kind === 'book') {
        offset.z += side * 0.046
        thumb.set(-side * (h + 0.03), 0.022, -0.078)
      } else thumb.set(-side * 0.068, 0.023, -0.049)
      if (grip.crate) {
        // A rigid grip follows the two rails at the near corners. Pass
        // one corner at a time across the front face on a quarter-turn;
        // the other hand remains seated throughout the transfer.
        const quarter = Math.PI / 2,
          n = Math.floor(angle / quarter)
        const a = angle - n * quarter
        const u = Math.abs(n % 2) ? d : w,
          v = Math.abs(n % 2) ? w : d
        const handover = side < 0 ? 0.19 : 0.53
        const t = smoothstep(a / quarter, handover, handover + 0.28)
        rotation.setFromAxisAngle(up, a)
        turn.setFromAxisAngle(up, a - quarter)
        offset.set(side * (u / 2 + 0.022), 0.28 * h, v / 2 + 0.059).applyQuaternion(rotation)
        alternate.set(side * (v / 2 + 0.022), 0.28 * h, u / 2 + 0.059).applyQuaternion(turn)
        offset.lerp(alternate, t)
        offset.z += 0.038 * 4 * t * (1 - t)
        rotation.slerp(turn, t)
        thumb.set(-side * 0.073, 0.031, -0.049)
      }
      if (kind === 'camera') {
        // Right index on the shutter, left palm beneath the lens. During
        // a half-turn that contact transfers to the opposite hand.
        const button = (grip.shutter = smoothstep(side * c, 0.58, 0.95))
        const lens = smoothstep(-side * c, 0.46, 0.96)
        offset.lerp(
          alternate.set(side * (0.42 * h + 0.06) - 0.24 * d * s, -0.42 * h - 0.021, -0.24 * d * c),
          lens,
        )
        turn.setFromAxisAngle(up, Math.atan2(side * s, side * c))
        alternate.set(side * (w / 2 + 0.021), 0, d * 0.5 + 0.043).applyQuaternion(turn)
        offset.lerp(alternate, button)
        rotation.slerp(turn, button)
        thumb.lerp(alternate.set(-side * 0.071, 0.019, -0.033), button)
      }
    }
    // A palm cannot keep rolling through an inverted pour. Unload the
    // support hand first, sweep it around the nearest side of the glass,
    // then let the working hand follow it. Their release windows do not
    // overlap, and at full inversion both return to the cylindrical wall.
    let wristTilt = tilt
    grip.release = 0
    const pitch = 2 * Math.atan2(tilt.x, tilt.w)
    if (grip.cylinder || kind === 'book' || kind === 'camera') {
      // Stagger the transfers. Inspection of a book already presents its
      // face at 60 degrees, so that grip keeps both pads until that point.
      const support = side < 0
      const start = support ? (grip.cylinder ? 48 : 64) : 109
      const end = support ? 108 : 169
      const flip = smoothstep(Math.abs(pitch), degToRad(start), degToRad(end))
      grip.release = 4 * flip * (1 - flip)
      if (flip > 0) {
        wristTilt = turn.setFromAxisAngle(xAxis, pitch - Math.sign(pitch) * Math.PI * flip)
        if (kind === 'bottle') offset.y *= 1 - smoothstep(flip, 0, 0.54)
        if (kind === 'book') offset.z = lerp(offset.z, side * 0.092 - offset.z, flip)
        if (kind === 'camera') {
          // At steep angles the shutter is no longer on the upper edge.
          // Slide the working hand down to the near side of the body.
          grip.shutter *= 1 - flip
          const width = (Math.abs(c) * w + Math.abs(s) * d) * 0.5
          offset.lerp(alternate.set(side * (width + 0.024), 0, d * 0.37 + 0.042), flip)
          rotation.slerp(neutral, flip)
          thumb.lerp(alternate.set(-side * 0.063, 0.017, -0.035), flip)
        }
        offset.x += side * 0.036 * grip.release
      }
    }
    offset.applyQuaternion(wristTilt)
    rotation.premultiply(wristTilt)
  }
  return { fit, grip }
}

// Fixed phalanx lengths and MCP locations, from index to little finger.
const fingerLengths = [
  [0.035, 0.022, 0.017],
  [0.039, 0.025, 0.018],
  [0.036, 0.023, 0.017],
  [0.03, 0.019, 0.015],
]
const knuckles = [0.079, 0.082, 0.079, 0.072]
export function hand(root: T.Group, clothes: ReturnType<typeof wardrobe>, side: number) {
  const palm = clothes.part(root, 'palm', side < 0 ? '.L' : '.R')
  const skin = fingers(palm, side)
  const { fit, grip } = socket(side)
  const point = new T.Vector3(),
    axis = new T.Vector3(),
    pole = new T.Vector3()
  let travel = side < 0 ? 0 : 2,
    pressure = 0
  function bone(i: number, direction: T.Vector3, length: number) {
    const joint = i + Math.floor(i / 3)
    skin.joints[joint].copy(point)
    point.addScaledVector(direction, length)
    skin.joints[joint + 1].copy(point)
  }
  function curl(dt: number, amount: number, turn: number, pointAt: number, handle = 0) {
    // Adapted from workshop/regrip: measure object rotation in the hand
    // frame. Unload one finger at a time, offset by two on the other hand.
    if (dt > 0) {
      travel = (travel + Math.min(turn * 2.9, dt * 7)) % 5
      pressure = T.MathUtils.damp(pressure, smoothstep(turn / dt, 0.08, 1.1), 21, dt)
    }
    amount *= 1 - 0.86 * grip.release
    const relief = (digit: number) => {
      const t = (travel + 5 - digit) % 5
      return t >= 1 ? 0 : Math.sin(t * Math.PI) ** 2 * pressure * amount
    }
    for (let i = 0; i < 4; ++i) {
      const length = fingerLengths[i],
        lift = relief(i)
      const spread = 0.03 - i * 0.02
      point.set(-side * 0.009, spread, -knuckles[i])
      let arc = 0
      for (let j = 0; j < 3; ++j) {
        let bend = grip.crate ? 0.022 : [0.052, 0.087, 0.105][j]
        if (grip.cylinder) {
          // A sequence of chords: each pad follows the side wall at its
          // own depth. The loop grip hooks the first two fingers inside.
          const step = Math.asin(clamp(length[j] / (2 * (grip.cylinder + 0.012)), 0, 1))
          bend = arc + step + (knuckles[i] - 0.082) / (grip.cylinder + 0.012)
          arc += 2 * step
          const hook = (i < 2 ? [0.2, 1.56, 3.01] : [0.32, 1.46, 2.5])[j]
          bend = lerp(bend, hook, grip.handle)
        }
        const shutter = grip.shutter
        bend = lerp(bend, (i ? [0.11, 0.78, 1.48] : [1.55, 1.42, 1.3])[j], shutter)
        const idle = (0.17 + i * 0.055) * (1 + j * 1.23) * (i ? 1 + pointAt : 1 - pointAt)
        bend = lerp(idle, bend, amount) - lift * (0.23 + j * 0.039)
        // A drawer bar needs four flexed fingers rather than an index
        // press. Leave the pads gathered instead of curling a fist.
        if (handle) bend = lerp(bend, [-0.134, 0.442, 1.368][j] + i * 0.055, handle)
        const rise =
          spread * 2.3 * (1 - amount) * (1 - pointAt) + (i ? 0 : shutter * amount * [0.79, 0.11, -0.09][j])
        const hook = !i && !j ? amount * grip.handle * 0.21 : 0
        axis.set(-side * Math.sin(bend), rise - hook, -Math.cos(bend)).normalize()
        bone(i * 3 + j, axis, length[j])
      }
    }
    // Opposed thumb. Solve the basal and distal links to the pad target,
    // keeping their lengths fixed even for thick objects.
    point.set(-side * 0.018, 0.006, -0.022)
    axis
      .set(-side * 0.041, 0.048, -0.081)
      .lerp(grip.thumb, amount)
      .sub(point)
    if (handle) axis.lerp(pole.set(-side * 0.039, 0.043, -0.063), handle)
    axis.y += relief(4) * 0.013
    const d = clamp(axis.length(), 0.032, 0.085)
    axis.normalize()
    pole.set(-side * 0.8, 0.65, 0.55)
    pole.addScaledVector(axis, -axis.dot(pole)).normalize()
    const cosine = (d * d + 0.045 ** 2 - 0.041 ** 2) / (2 * d * 0.045)
    pole.multiplyScalar(Math.sqrt(1 - cosine * cosine)).addScaledVector(axis, cosine)
    bone(12, pole, 0.045)
    axis.multiplyScalar(d).addScaledVector(pole, -0.045).normalize()
    bone(13, axis, 0.023)
    bone(14, axis, 0.018)
    skin.update()
  }
  return { side, palm, fit, grip, curl, shoulder: new T.Vector3() }
}

export function carry() {
  const pos = new T.Vector3(),
    view = new T.Vector3(),
    error = new T.Vector3()
  const initial = new T.Vector3(),
    start = new T.Quaternion(),
    rotation = new T.Quaternion()
  const tilt = new T.Quaternion(),
    heading = new T.Quaternion(),
    inverse = new T.Quaternion()
  let previous: T.Object3D | undefined,
    age = 0,
    lastYaw = 0,
    lastPitch = 0,
    inspection = 0
  const pose = { pos, amount: 0, turn: 0 }
  return (
    dt: number,
    item: Held | undefined,
    body: T.Group,
    hands: ReturnType<typeof hand>[],
    eye: number,
    pitch: number,
    reduced: boolean,
    sway: number,
  ) => {
    pose.amount = pose.turn = 0
    if (!item) {
      previous = undefined
      return pose
    }
    const { object, kind } = item
    let yaw = -degToRad(item.yaw ?? 0),
      spin = degToRad(item.pitch ?? 0)
    if (previous !== object) {
      previous = object
      age = inspection = 0
      lastYaw = yaw
      lastPitch = spin
      initial.copy(object.position)
      start.copy(object.quaternion)
    }
    const heavy = kind === 'crate' || kind === 'box'
    const duration = heavy ? 0.45 : 0.32
    age += dt
    const lift = reduced ? 1 : smoothstep(age / duration, 0.31, 1)
    const inspect = (inspection = reduced
      ? (item.examine ?? 0)
      : T.MathUtils.damp(inspection, item.examine ?? 0, 16, dt))
    pose.amount = reduced ? 1 : smoothstep(age / duration, 0, 0.46)
    const delta = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw))
    const speed = heavy ? 4.7 : kind === 'mug' || kind === 'bottle' ? 4.25 : 7
    const arc = Math.hypot(delta, spin - lastPitch)
    const blend = reduced || arc < 1e-6 ? 1 : Math.min(1 - Math.exp(-23 * dt), (speed * dt) / arc)
    pose.turn = arc * blend
    yaw = lastYaw + delta * blend
    spin = lerp(lastPitch, spin, blend)
    lastYaw = yaw
    lastPitch = spin
    // Retain a level drink. Tilt the cover toward the reader and raise
    // the camera to the eye. Hands and prop share a single rigid transform.
    const book = kind === 'book'
    const angle = spin + (book ? 0.29 + inspect * 0.76 : 0) + (kind === 'camera' || book ? pitch * 0.87 : 0)
    tilt.setFromAxisAngle(xAxis, angle)
    heading.setFromAxisAngle(up, yaw)
    rotation.multiplyQuaternions(tilt, heading)
    const reach = heavy ? 0.575 : lerp(0.448, 0.349, inspect)
    const drop = heavy ? lerp(0.249, 0.103, inspect) : lerp(0.167, 0.024, inspect)
    const lateral = (heavy || kind === 'camera' ? 0 : 0.107 * (1 - inspect)) + sway
    for (const h of hands) h.fit(item, yaw, tilt, inspect)
    // Project the whole prop into the intersection of both reach spheres.
    // Above the head this may put the camera inside a large case. Lower
    // the carry direction far enough to retain near-plane clearance.
    const [w, h, d] = item.size
    inverse.copy(rotation).invert()
    function project(angle: number) {
      view
        .set(lateral, -drop * (1 - 0.87 * smoothstep(-pitch, 0.7, 1.4)), -reach)
        .applyAxisAngle(xAxis, angle)
      pos.set(view.x, view.y + eye, view.z)
      const limit = lengths.sleeve + lengths.forearm - 0.01
      for (let pass = 0; pass < 4; ++pass) {
        for (const arm of hands) {
          if (arm.grip.weight < 0.01) continue
          error.addVectors(pos, arm.grip.offset).sub(arm.shoulder)
          const distance = error.length()
          if (distance > limit) pos.addScaledVector(error, (limit - distance) / distance)
        }
      }
      error.set(0, eye, 0).sub(pos).applyQuaternion(inverse)
      return Math.hypot(
        Math.max(0, Math.abs(error.x) - w / 2),
        Math.max(0, Math.abs(error.y) - h / 2),
        Math.max(0, Math.abs(error.z) - d / 2),
      )
    }
    const look = clamp(pitch, -1.32, 1.32)
    if (project(look) < 0.105) {
      let lo = 0,
        hi = look
      for (let i = 0; i < 7; ++i) {
        const angle = (lo + hi) / 2
        if (project(angle) < 0.105) hi = angle
        else lo = angle
      }
      project(lo)
    }
    heading.copy(rotation).invert()
    if (lift < 1) {
      inverse.copy(body.quaternion).invert()
      pos.lerp(error.subVectors(initial, body.position).applyQuaternion(inverse), 1 - lift)
      rotation.slerp(inverse.multiply(start), 1 - lift)
      pos.y += Math.sin(Math.PI * lift) * 0.055
    }
    // Very large author-supplied props can exceed the reachable workspace.
    // Keep the eye outside their bounds even during the pickup transition.
    const eyeOffset = error.set(0, eye, 0).sub(pos).applyQuaternion(inverse.copy(rotation).invert())
    const ratio = Math.max(
      Math.abs(eyeOffset.x) / (w / 2 + 0.074),
      Math.abs(eyeOffset.y) / (h / 2 + 0.074),
      Math.abs(eyeOffset.z) / (d / 2 + 0.074),
    )
    if (ratio < 1) {
      if (ratio < 1e-6) pos.set(0, eye - drop, -Math.max(w, h, d))
      else pos.set(0, eye, 0).addScaledVector(eyeOffset.applyQuaternion(rotation), -1 / ratio)
    }
    object.position.copy(pos).applyQuaternion(body.quaternion).add(body.position)
    object.quaternion.multiplyQuaternions(body.quaternion, rotation)
    item.constrain?.(object.position, object.quaternion)
    if (item.constrain || lift < 1) {
      // Retain pad contact through both the lift and obstacle avoidance,
      // including a turn applied by the collision solver.
      inverse.copy(body.quaternion).invert()
      pos.subVectors(object.position, body.position).applyQuaternion(inverse)
      const correction = tilt.copy(inverse).multiply(object.quaternion).multiply(heading)
      for (const { grip } of hands) {
        grip.offset.applyQuaternion(correction)
        grip.rotation.premultiply(correction)
      }
    }
    return pose
  }
}
