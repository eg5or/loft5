import * as T from 'three'
import { bodyContacts, socketPoint, type BodyContacts } from './contacts.js'
import type { World } from './world.js'
import { wardrobe, lengths } from './garment.js'
import { carry, hand, type Held } from './grip.js'
import { headMotion, stepLength } from './motion.js'
import { footsteps } from './steps.js'

const { clamp, degToRad, damp, smoothstep, lerp } = T.MathUtils
const down = new T.Vector3(0, -1, 0),
  up = new T.Vector3(0, 1, 0)
export interface BodyFrame {
  x: number
  y: number
  z: number
  yaw: number
  pitch: number
  grounded?: boolean
  vy?: number
  eyeHeight?: number
  crouch?: number
  seated?: number
  squeeze?: number
  reduced?: boolean
  muted?: boolean
  surface?: string
  floor?: (x: number, z: number) => number
  reach?: T.Vector3
  reachId?: string
  held?: Held
}

// Compact adaptation of the workshop's two-bone solver. Project the old
// elbow pole onto the new plane before steering. This prevents a flip on
// crossing a singularity. Both link lengths are invariants, even at zero
// distance or with a target far outside the reach sphere.
function hinge(first: number, second: number, arm: boolean, side: number, contacts?: BodyContacts) {
  const flex = degToRad(arm ? 149 : 143)
  const min = Math.sqrt(first ** 2 + second ** 2 + 2 * first * second * Math.cos(flex))
  const max = first + second - (arm ? 0.006 : 0.002)
  const previous = new T.Vector3(),
    pole = new T.Vector3(),
    axis = new T.Vector3()
  const centre = new T.Vector3(),
    trial = new T.Vector3(),
    testPoint = new T.Vector3()
  const direction = new T.Vector3(),
    tangent = new T.Vector3()
  return (a: T.Mesh, b: T.Mesh, origin: T.Vector3, tip: T.Vector3, hint: T.Vector3, dt: number) => {
    axis.subVectors(tip, origin)
    const raw = axis.length(),
      d = clamp(raw, min, max)
    if (raw < 1e-8) axis.copy(down)
    else axis.multiplyScalar(1 / raw)
    tip.copy(origin).addScaledVector(axis, d)
    pole.copy(hint).addScaledVector(axis, -axis.dot(hint))
    previous.addScaledVector(axis, -axis.dot(previous))
    if (pole.lengthSq() < 1e-8) {
      if (previous.lengthSq() > 1e-8) pole.copy(previous)
      else {
        pole.set(0, Math.abs(axis.y) < 0.9 ? 1 : 0, Math.abs(axis.y) < 0.9 ? 0 : 1)
        pole.addScaledVector(axis, -axis.dot(pole))
      }
    }
    pole.normalize()
    const along = (d * d + first * first - second * second) / (2 * d)
    const bend = Math.sqrt(Math.max(0, first * first - along * along))
    centre.copy(origin).addScaledVector(axis, along)
    // The hinge is free to trace a circle about the line between its two
    // endpoints. Swivel around that circle to protect the elbow or knee
    // without shortening a bone or moving a planted sole or pad.
    if (contacts) {
      const radius = arm ? 0.057 : 0.077
      let best = contacts.avoid(testPoint.copy(centre).addScaledVector(pole, bend), radius, false)
      if (best > 0) {
        let chosen = 0
        for (let i = 1; i <= 5; i++) {
          for (let sideIndex = 0; sideIndex < 2; sideIndex++) {
            const angle = side * (sideIndex === 0 ? 1 : -1) * i * 0.265
            trial.copy(pole).applyAxisAngle(axis, angle)
            const cost =
              contacts.avoid(testPoint.copy(centre).addScaledVector(trial, bend), radius, false) +
              0.00031 * angle * angle
            if (cost < best) {
              best = cost
              chosen = angle
            }
          }
          if (best <= 0.00031 * (i * 0.265) ** 2) break
        }
        if (chosen) pole.applyAxisAngle(axis, chosen)
      }
    }
    if (previous.lengthSq() > 1e-8 && dt > 0) {
      previous.normalize()
      tangent.crossVectors(axis, previous)
      const angle = Math.atan2(tangent.dot(pole), previous.dot(pole))
      const limit = (arm ? 11 : 15) * dt
      if (Math.abs(angle) > limit) pole.copy(previous).applyAxisAngle(axis, Math.sign(angle) * limit)
    }
    previous.copy(pole)
    a.position.copy(origin)
    b.position.copy(centre).addScaledVector(pole, bend)
    a.quaternion.setFromUnitVectors(down, direction.subVectors(b.position, origin).normalize())
    b.quaternion.setFromUnitVectors(down, direction.subVectors(tip, b.position).normalize())
  }
}

export function createBody(scene: T.Scene, camera: T.PerspectiveCamera, world?: World) {
  const contacts = world && bodyContacts(world)
  const socket = new T.Vector3(),
    pickup = new T.Vector3(),
    localReach = new T.Vector3(),
    correction = new T.Vector3()
  let previousItem: T.Object3D | undefined,
    pickupTime = 1,
    dip = 0,
    protract = 0
  const root = new T.Group()
  root.name = 'loft5.body'
  root.userData.pickThrough = root.userData.loftBody = true
  scene.add(root)
  const clothes = wardrobe(),
    jacket = clothes.part(root, 'jacket'),
    hips = clothes.part(root, 'hips')
  const limbs = [-1, 1].map((side) => {
    const suffix = side < 0 ? '.L' : '.R'
    return {
      ...hand(root, clothes, side),
      thigh: clothes.part(root, 'thigh', suffix),
      shin: clothes.part(root, 'shin', suffix),
      shoe: clothes.part(root, 'shoe', suffix),
      sleeve: clothes.part(root, 'sleeve', suffix),
      forearm: clothes.part(root, 'forearm', suffix),
      arm: hinge(lengths.sleeve, lengths.forearm, true, side, contacts),
      leg: hinge(lengths.thigh, lengths.shin, false, side, contacts),
      hip: new T.Vector3(),
      wrist: new T.Vector3(),
      turn: new T.Quaternion(),
      gripAmount: 0,
    }
  })
  // Visible in reflections, never a blocker for the interaction ray.
  root.traverse((node) => {
    node.raycast = () => {}
  })
  const head = headMotion(),
    steps = footsteps(),
    hold = carry()
  let bob = head(0, 0, 0, false)
  const hint = new T.Vector3(),
    tmp = new T.Vector3(),
    movement = new T.Vector3()
  const inverse = new T.Quaternion(),
    turn = new T.Quaternion()
  let started = false,
    disposed = false,
    wasGrounded = true,
    lastYaw = 0,
    lastVy = 0
  let phase = 0,
    weight = 0,
    twist = 0,
    pass = 0,
    bow = 0,
    air = 0,
    push = 0
  let landing = 0,
    rise = 0,
    speed = 0,
    reach = 0
  function update(dt: number, frame: BodyFrame) {
    if (disposed) return
    const { x, y, z, grounded = true, reduced = false, crouch = 0, seated = 0 } = frame
    const yaw = degToRad(frame.yaw),
      pitch = degToRad(frame.pitch)
    contacts?.begin(x, y, z, yaw)
    const reachPoint =
      frame.reach && world && frame.reachId
        ? socketPoint(world, frame.reachId, frame.reach, socket)
        : frame.reach
    const dx = x - root.position.x,
      dz = z - root.position.z,
      dy = y - root.position.y
    const reset = !started || Math.hypot(dx, dz) > 0.75 || Math.abs(dy) > 0.68
    const approach = (v: number, goal: number, rate: number) => (reset ? goal : damp(v, goal, rate, dt))
    root.position.set(x, y, z)
    root.rotation.y = -yaw
    inverse.copy(root.quaternion).invert()
    const landed = !reset && grounded && !wasGrounded
    const travel = reset || !grounded || landed || seated > 0.1 || dt <= 0 ? 0 : Math.hypot(dx, dz)
    if (dt > 0 || reset) {
      speed = travel > 0 ? travel / dt : 0
      const change = Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw))
      twist = reset || reduced ? 0 : clamp(damp(twist + change, 0, 12, dt), -0.5, 0.5)
      const walk = stepLength(speed),
        next = phase + travel / walk
      if (!frame.muted) {
        const surface = grounded && y > 0.04 ? 'stair' : (frame.surface ?? 'wood')
        if (landed && lastVy < -0.8) steps.play(surface, 0, Math.min(1.55, -lastVy / 3))
        else if (Math.floor(next) !== Math.floor(phase))
          steps.play(
            surface,
            Math.floor(next) % 2 ? 1 : -1,
            (0.62 + 0.45 * smoothstep(speed, 1.5, 3.2)) * (1 - 0.52 * crouch),
          )
      }
      phase = next % 2
      lastYaw = yaw
      lastVy = frame.vy ?? 0
      if (landed) landing = Math.min(0.068, Math.max(0, -dy) * 0.48)
      landing = approach(landing, 0, 13)
      rise = !grounded || landed || reset ? 0 : damp(rise - dy, 0, 17, dt)
      wasGrounded = grounded
      if (travel > 0) movement.set(dx / travel, 0, dz / travel).applyQuaternion(inverse)
      weight = approach(weight, smoothstep(speed, 0.01, 0.75), 17)
    }
    started = true
    const lateral = speed * movement.x,
      run = smoothstep(speed, 1.72, 3.38)
    if (dt > 0 || reset) bob = head(dt, travel, lateral, reduced)
    pass = approach(pass, frame.squeeze ?? 0, 14)
    air = grounded ? 0 : approach(air, 1, 11)
    const tuck = frame.floor ? air * smoothstep(y - frame.floor(x, z), 0, 0.24) : air
    bow = approach(bow, smoothstep(-pitch, 0.36, 1.39), 13)
    push = approach(push, -movement.z * run, 12)
    reach = approach(reach, frame.reach && !frame.held ? 1 : 0, frame.reach ? 23 : 12)
    if (frame.held?.object !== previousItem) {
      previousItem = frame.held?.object
      pickupTime = 0
      if (previousItem) pickup.copy(previousItem.position)
    }
    pickupTime += dt
    const gathering = previousItem && !reduced ? 1 - smoothstep(pickupTime, 0.085, 0.38) : 0
    const goal = gathering ? pickup : reachPoint
    if (goal) localReach.copy(goal).sub(root.position).applyQuaternion(inverse)
    else localReach.set(0, 0, 0)
    // Low contacts recruit the knees and torso. Clamp the shoulder travel
    // even for a remote switch. No head bob is added for reduced motion.
    const seek = grounded && goal ? Math.max(gathering, reach) : 0
    const targetDrop = clamp(1.31 - 0.49 * crouch - 0.44 * seated - localReach.y, 0, 1.1)
    const toward = clamp(-localReach.z, 0, 1)
    dip = approach(dip, seek * targetDrop * (1 - seated), goal ? 18 : 11)
    protract = approach(protract, seek * smoothstep(toward, 0.2, 0.77), goal ? 24 : 12)
    const yawOffset = twist + pass * (frame.held ? 0.67 : 1.16)
    const lean = 0.12 * bow + 0.27 * crouch + 0.09 * push + 0.11 * reach + 0.29 * dip + 0.119 * protract
    const leanHeight = reduced ? 0 : 0.036 * bow + landing + 0.141 * dip
    const eye = (frame.eyeHeight ?? 1.59 - 0.5 * crouch - 0.46 * seated) + bob.height + rise - leanHeight
    camera.position.set(x, y + eye, z)
    camera.rotation.set(pitch + bob.pitch, -yaw, bob.roll, 'YXZ')
    camera.updateMatrixWorld()
    const swing = Math.cos(phase * Math.PI) * weight
    const shift = Math.sin(phase * Math.PI) * weight * 0.017
    jacket.position.set(
      shift,
      eye - 0.186 - 0.097 * dip,
      Math.max(
        0.052 + 0.032 * bow,
        0.082 + 0.081 * bow - 0.027 * reach - 0.025 * push - 0.049 * protract - 0.025 * dip,
      ),
    )
    jacket.position.applyAxisAngle(up, yawOffset)
    jacket.rotation.set(-lean, yawOffset - swing * 0.063, -0.013 * lateral, 'YXZ')
    hips.position.set(0, -0.484, 0).applyQuaternion(jacket.quaternion).add(jacket.position)
    hips.rotation.y = yawOffset + swing * 0.048
    const baseHip = hips.position.y
    for (const limb of limbs) {
      const { shoe, side, hip } = limb
      // One half-cycle in stance (the foot travels opposite the root),
      // one in swing. Probe each landing separately, including on stairs.
      const t = (phase + (side > 0 ? 1 : 0)) % 2
      const stance = t < 1 ? 0.5 - t : smoothstep(t, 1, 2) - 0.5
      const lift = t < 1 ? 0 : Math.sin((t - 1) * Math.PI) * weight
      const stride = stance * stepLength(speed) * weight * (1 - 0.31 * crouch)
      const offset = (1 - pass * 0.4) * side * (0.101 + 0.034 * crouch + 0.042 * seated)
      shoe.position
        .set(offset, 0, 0.01 - 0.225 * seated + (side > 0 ? 0.103 : -0.092) * tuck)
        .applyAxisAngle(up, yawOffset)
      shoe.position.x += side * Math.max(-0.035, side * movement.x * stride * 0.38)
      shoe.position.z += movement.z * stride
      let stair = 0
      if (grounded && frame.floor) {
        // A running stride can span two short treads. Shorten it to the
        // nearest riser instead of planting a sole below the upper step.
        tmp.copy(shoe.position).applyQuaternion(root.quaternion)
        for (let fraction = 1; fraction > 0; fraction -= 0.125) {
          const delta = frame.floor(x + tmp.x * fraction, z + tmp.z * fraction) - y
          if (!Number.isFinite(delta) || Math.abs(delta) > 0.205) continue
          stair = delta
          shoe.position.multiplyScalar(fraction)
          break
        }
      }
      if (contacts && grounded && !seated) {
        shoe.position.y = lengths.ankle + stair
        contacts.avoid(shoe.position, 0.092)
        if (frame.floor) {
          tmp.copy(shoe.position).applyQuaternion(root.quaternion)
          const candidate = frame.floor(x + tmp.x, z + tmp.z) - y
          if (Number.isFinite(candidate) && Math.abs(candidate) <= 0.205) stair = candidate
        }
      }
      shoe.position.y = lengths.ankle + stair + lift * (0.106 + 0.11 * run) + tuck * (side > 0 ? 0.074 : 0.13)
      shoe.rotation.set(-lift * (0.19 + 0.28 * run) - tuck * 0.24, yawOffset - side * 0.097, 0, 'YXZ')
      hip
        .set(side * 0.093, 0, 0)
        .applyQuaternion(hips.quaternion)
        .add(hips.position)
      const horizontal = (hip.x - shoe.position.x) ** 2 + (hip.z - shoe.position.z) ** 2
      const reachY = Math.sqrt(Math.max(0, (lengths.thigh + lengths.shin - 0.002) ** 2 - horizontal))
      hips.position.y = Math.min(hips.position.y, shoe.position.y + reachY)
    }
    jacket.position.y += hips.position.y - baseHip
    for (const limb of limbs) {
      const { side, hip, thigh, shin, leg, shoe, shoulder } = limb
      hip.y = hips.position.y
      hint.set(0.14 * side, 0, -1).applyQuaternion(hips.quaternion)
      leg(thigh, shin, hip, shoe.position, hint, dt)
      shoulder
        .set(side * 0.185, 0, 0)
        .applyQuaternion(jacket.quaternion)
        .add(jacket.position)
      if (goal && (side > 0 || gathering)) {
        correction.subVectors(localReach, shoulder).clampLength(0, 1.1)
        shoulder.addScaledVector(correction, 0.052 * seek)
      }
      if (contacts) {
        correction.copy(shoulder)
        contacts.avoid(correction, 0.051)
        shoulder.add(correction.sub(shoulder).clampLength(0, 0.062))
      }
    }
    const held = hold(
      dt,
      frame.held,
      root,
      limbs,
      eye,
      pitch,
      reduced,
      reduced ? 0 : shift * 0.53 + twist * 0.04,
    )
    for (const limb of limbs) {
      const { arm, sleeve, forearm, shoulder, side, palm, grip, wrist } = limb
      const stride = -side * swing
      const pointing = side > 0 && frame.reach ? reach : 0
      tmp
        .set(
          side * (0.258 - 0.115 * pass + 0.035 * crouch),
          shoulder.y - 0.548 + 0.103 * run + 0.187 * pass + 0.243 * seated + 0.121 * air,
          -0.031 +
            stride * (0.19 + 0.067 * run) -
            0.224 * pass -
            0.158 * crouch -
            0.241 * seated -
            0.102 * air,
        )
        .applyAxisAngle(up, yawOffset)
      turn.setFromEuler(
        angles.set(
          -1.1 + 0.43 * run + 0.63 * seated + 0.48 * pass - 0.37 * stride,
          yawOffset + side * (0.12 + pass * 0.33),
          0,
          'YXZ',
        ),
      )
      const horizontal = pointing && world?.drawers.some((q) => q.id === frame.reachId)
      const grasp =
        !!pointing &&
        (horizontal ||
          world?.doors.some((d) => d.id === frame.reachId && d.progress < 0.93) ||
          world?.devices.stations.get(frame.reachId ?? '')?.kind === 'fridge')
      if (pointing && reachPoint) {
        const aim = hint.copy(reachPoint).sub(root.position).applyQuaternion(inverse).sub(shoulder)
        const distance = aim.length()
        aim.multiplyScalar(1 / Math.max(distance, 1e-8))
        target.setFromUnitVectors(indexAxis, aim)
        if (grasp) {
          // Rotate over a horizontal pull, leave the wrist vertical for a
          // fridge. Solve the wrist from the measured pad after flexion.
          const closure = smoothstep(pointing, 0.53, 0.98)
          if (horizontal) target.multiply(roll.setFromAxisAngle(indexAxis, -1.34 * closure))
          limb.curl(dt, 0, held.turn, pointing, closure)
          correction.copy(palm.userData.pads[0]).applyQuaternion(target)
          aim.multiplyScalar(distance).sub(correction)
        } else aim.multiplyScalar(Math.max(0, distance - 0.1562))
        turn.slerp(target, pointing)
        tmp.lerp(aim.add(shoulder), pointing)
      }
      const contact = held.amount * grip.weight
      if (contact) {
        tmp.lerp(hint.addVectors(held.pos, grip.offset), contact)
        turn.slerp(grip.rotation, contact)
      }
      // Keep the relaxed knuckles clear of the wall when turning or
      // crouching. A grip already uses the carried object's swept envelope.
      if (contacts && !contact && !pointing) {
        correction.copy(tmp)
        const depth = contacts.avoid(correction, 0.091)
        if (depth > 0) {
          tmp.copy(correction)
          tmp.y += Math.min(0.109, Math.sqrt(depth) * 1.25)
        }
      }
      // Preserve exact surface contacts. Ease only the unloaded return.
      const follow = reset || reduced || contact > 0 || pointing > 0 ? 1 : 1 - Math.exp(-dt * 22)
      wrist.lerp(tmp, follow)
      limb.turn.slerp(turn, follow)
      limb.gripAmount = lerp(limb.gripAmount, contact, follow)
      hint.set(side * 0.54, -0.97, 0.51).applyAxisAngle(up, yawOffset)
      if (contacts && !contact && !pointing) contacts.avoid(wrist, 0.068)
      if (contact || pointing) {
        // Steer the elbow toward the back of the hand. This unloads the
        // wrist in a rotated grip while retaining the anatomical bend pole.
        correction.set(0, 0, -1).applyQuaternion(limb.turn)
        hint.addScaledVector(correction, -0.43 * Math.max(contact, pointing))
      }
      arm(sleeve, forearm, shoulder, wrist, hint, dt)
      palm.position.copy(wrist)
      palm.quaternion.copy(limb.turn)
      if (!grasp) limb.curl(dt, limb.gripAmount, held.turn, pointing)
    }
  }
  const angles = new T.Euler(),
    roll = new T.Quaternion(),
    target = new T.Quaternion(),
    indexAxis = new T.Vector3(-0.009, 0.03, -0.153).normalize()
  function dispose() {
    disposed = true
    steps.dispose()
    // The scene owns all draw resources. release(scene) disposes shared
    // geometries, materials and the shared atlas exactly once.
  }
  return { root, update, unlock: steps.unlock, dispose }
}
