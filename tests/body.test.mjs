import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { createBody } from '../dist/body.js'
import { makeProp } from '../dist/models.js'
import { release } from '../dist/scene.js'
import { stepLength } from '../dist/motion.js'

const sizes = {
  bottle: [0.082, 0.285, 0.082],
  mug: [0.13, 0.105, 0.094],
  book: [0.175, 0.038, 0.235],
  camera: [0.17, 0.104, 0.14],
  crate: [0.46, 0.315, 0.32],
}
const close = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b)
function rig(t) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(64, 1.4, 0.035, 180)
  const body = createBody(scene, camera)
  const frame = { x: 2, y: 0, z: 3, yaw: 0, pitch: 0, grounded: true }
  function tick(state = {}, n = 1, dt = 1 / 60) {
    Object.assign(frame, state)
    for (let i = 0; i < n; ++i) body.update(dt, frame)
    scene.updateMatrixWorld()
  }
  function hold(kind, examine = 0) {
    const size = sizes[kind]
    const object = makeProp({ id: kind, kind, size, at: [2, 2.45] })
    object.position.set(2, 0.85, 2.45)
    scene.add(object)
    return { kind, size, object, examine }
  }
  const part = (name) => body.root.getObjectByName(name)
  function pad(side, finger, object = scene) {
    const palm = part('palm.' + side)
    return object.worldToLocal(palm.localToWorld(palm.userData.pads[finger].clone()))
  }
  function lengths() {
    for (const suffix of ['.L', '.R']) {
      const distance = (a, b) => part(a + suffix).position.distanceTo(part(b + suffix).position)
      close(distance('sleeve', 'forearm'), 0.32)
      close(distance('forearm', 'palm'), 0.275)
      close(distance('thigh', 'shin'), 0.44)
      close(distance('shin', 'shoe'), 0.435)
    }
  }
  tick({}, 1, 0)
  t.after(() => {
    body.dispose()
    release(scene)
  })
  return { body, scene, camera, tick, hold, part, pad, lengths }
}

test('joint lengths, sole contacts, shoulder turn and camera track changes of stance', (t) => {
  const { tick, part, camera, lengths } = rig(t)
  close(camera.position.y, 1.59)
  tick({ pitch: -85 }, 45)
  assert.ok(camera.position.y < 1.57)
  assert.ok(part('jacket').rotation.x < -0.09)
  tick({ reduced: true, crouch: 1 }, 30)
  close(camera.position.y, 1.09)
  assert.ok(part('thigh.R').position.z - part('shin.R').position.z > 0.35)
  lengths()
  tick({ seated: 1, crouch: 0 }, 30)
  close(camera.position.y, 1.13)
  assert.ok(part('shoe.L').position.z < -0.18)
  tick({ seated: 0, squeeze: 1 }, 30)
  assert.ok(part('jacket').rotation.y > 0.95)
  tick({ squeeze: 0, floor: (x) => (x < 2 ? 0.17 : 0) }, 50)
  close(part('shoe.L').position.y, 0.17 + 0.082)
  close(part('shoe.R').position.y, 0.082)
  lengths()
  tick({ grounded: false, vy: 1, y: 0.48 }, 20)
  assert.ok(part('shoe.R').position.y > 0.13)
  lengths()
  tick({ y: 0, grounded: true, vy: 0 })
  close(part('shoe.R').position.y, 0.082)
  lengths()
})

test('camera pose sampling between ticks cannot advance the gait or reset the bob', (t) => {
  const { tick, camera, part, lengths } = rig(t)
  for (let i = 1; i <= 30; i++) tick({ z: 3 - i * 0.053 })
  const before = camera.position.clone(),
    foot = part('shoe.L').position.clone()
  tick({}, 3, 0)
  close(camera.position.distanceTo(before), 0)
  close(foot.distanceTo(part('shoe.L').position), 0)
  tick({ yaw: 90 }, 1, 0)
  close(camera.getWorldDirection(new T.Vector3()).x, 1, 0.001)
  tick({ reduced: true })
  close(camera.position.y, 1.59)
  lengths()
})

test('an index reaches a switch but the arm cannot stretch toward a remote target', (t) => {
  const { tick, part, pad, lengths } = rig(t)
  const reach = new T.Vector3(2.095, 1.32, 2.45)
  tick({ reach }, 60)
  close(pad('R', 0).distanceTo(reach), 0, 0.002)
  tick({ reach: new T.Vector3(90, 90, 90) }, 45)
  assert.ok(part('sleeve.R').position.distanceTo(part('palm.R').position) < 0.59)
  lengths()
})

test('single-hand cylindrical wrap, a finger through the mug loop and mirrored handover', (t) => {
  const { tick, hold, pad, lengths } = rig(t)
  const bottle = hold('bottle')
  tick({ held: bottle }, 45)
  for (let i = 0; i < 5; ++i) {
    const p = pad('R', i, bottle.object)
    close(Math.hypot(p.x, p.z), 0.051, 0.004)
  }
  assert.ok(pad('L', 0, bottle.object).length() > 0.35)
  const mug = hold('mug')
  tick({ held: mug }, 60)
  function inLoop(side) {
    const { x, y, z } = pad(side, 0, mug.object)
    assert.ok(x > 0.032 && x < 0.05 && Math.abs(y) < 0.02 && Math.abs(z) < 0.008)
  }
  inLoop('R')
  mug.examine = 1
  for (let i = 0; i < 90; ++i) {
    mug.yaw = 2 * (i + 1)
    tick()
    lengths()
  }
  tick({}, 40)
  inLoop('L')
})

test('book thumbs oppose supporting fingers, lens is cradled and crate gripped at both edges', (t) => {
  const { tick, hold, pad, lengths } = rig(t)
  const book = hold('book', 1)
  tick({ held: book }, 60)
  for (const side of ['L', 'R']) {
    close(pad(side, 4, book.object).y, 0.028, 0.003)
    close(pad(side, 1, book.object).y, -0.025, 0.003)
  }
  const camera = hold('camera', 1)
  tick({ held: camera }, 60)
  assert.ok(pad('R', 0, camera.object).y > 0.045)
  assert.ok(pad('L', 3, camera.object).y < -0.043)
  const crate = hold('crate')
  tick({ held: crate }, 60)
  for (const side of ['L', 'R']) {
    close(pad(side, 4, crate.object).z, 0.17, 0.003)
    close(pad(side, 1, crate.object).x, side === 'R' ? 0.241 : -0.241, 0.003)
  }
  for (let i = 0; i < 180; ++i) {
    Object.assign(crate, { examine: 1, yaw: i * 2, pitch: 85 * Math.sin(i / 10) })
    tick({ pitch: 85 * Math.sin(i / 30), yaw: (i * 3) % 360 })
    assert.ok(crate.object.matrixWorld.elements.every(Number.isFinite))
    lengths()
  }
})

test('one material and atlas for the entire body, no ray obstruction or stale geometry uploads', (t) => {
  const { tick, part, body } = rig(t)
  const materials = new Set()
  let count = 0,
    triangles = 0
  body.root.traverse((node) => {
    if (!node.isMesh) return
    materials.add(node.material)
    count++
    triangles += node.geometry.index.count / 3
  })
  assert.equal(materials.size, 1)
  assert.ok(count <= 14 && triangles < 20000)
  const palm = part('palm.R')
  const attribute = palm.geometry.attributes.position
  const version = attribute.version
  tick({ z: 2.8, yaw: 40 }, 30)
  assert.equal(attribute.version, version)
  const ray = new T.Raycaster(new T.Vector3(2, 1.8, 2.8), new T.Vector3(0, -1, 0))
  assert.equal(ray.intersectObject(body.root).length, 0)
})

test('foot contacts alternate after real travel only, honour mute and unlock, and close audio on dispose', (t) => {
  const old = globalThis.AudioContext
  const events = []
  let closed = 0
  t.after(() => {
    if (old) globalThis.AudioContext = old
    else delete globalThis.AudioContext
  })
  globalThis.AudioContext = class {
    state = 'running'
    sampleRate = 8000
    createBuffer(_channels, length) {
      const data = new Float32Array(length)
      return { getChannelData: () => data }
    }
    createBufferSource() {
      return {
        playbackRate: {},
        connect: (gain) => gain,
        start() {
          events.push(this)
        },
      }
    }
    createGain() {
      return { gain: {}, connect() {} }
    }
    async close() {
      ++closed
    }
  }
  const { tick, body } = rig(t)
  let z = 3
  const stride = (options = {}) => {
    for (let i = 0; i < 30; i++) tick({ z: (z -= stepLength(1.3) / 30 + 1e-6), ...options })
  }
  stride()
  assert.equal(events.length, 0)
  body.unlock()
  stride({ surface: 'tile' })
  stride({ surface: 'wood' })
  assert.equal(events.length, 2)
  assert.notEqual(events[0].playbackRate.value, events[1].playbackRate.value)
  assert.notDeepEqual(events[0].buffer.getChannelData(0), events[1].buffer.getChannelData(0))
  tick({}, 60)
  stride({ muted: true })
  stride({ muted: false, grounded: false, vy: -2 })
  assert.equal(events.length, 2)
  tick({ grounded: true, vy: 0 })
  assert.equal(events.length, 3)
  body.dispose()
  body.dispose()
  assert.equal(closed, 1)
})

test('running uphill never plants the heel inside a second, short tread', (t) => {
  const { tick, part, lengths } = rig(t)
  const floor = (_x, z) => Math.max(0, Math.min(7, Math.floor((-z + 0.3) / 0.28))) * 0.165
  for (let i = 1; i < 250; ++i) {
    const z = 3 - i * 0.023,
      y = floor(2, z)
    tick({ z, y, pitch: -85, floor })
    for (const name of ['shoe.L', 'shoe.R']) {
      const foot = part(name).position
      assert.ok(y + foot.y - 0.082 >= floor(2 + foot.x, z + foot.z) - 0.00001)
    }
    lengths()
  }
})

test('eye remains outside the crate on an overhead inspection, including oversize props', (t) => {
  const { tick, hold, camera, lengths } = rig(t)
  for (const size of [
    [0.46, 0.315, 0.32],
    [0.55, 0.44, 0.49],
  ]) {
    const held = { ...hold('crate', 1), size }
    const bounds = new T.Box3().setFromCenterAndSize(new T.Vector3(), new T.Vector3(...size))
    for (const pitch of [-85, -25, 45, 75, 85]) {
      for (let i = 0; i < 36; ++i) {
        Object.assign(held, { pitch: -65, yaw: i * 10 })
        tick({ held, pitch, reduced: true })
        const eye = held.object.worldToLocal(camera.position.clone())
        assert.ok(bounds.distanceToPoint(eye) > 0.07)
        lengths()
      }
    }
  }
})

test('both hands follow the final world-space correction at a wall', (t) => {
  const { tick, hold, pad, lengths } = rig(t)
  const held = hold('mug', 1)
  tick({ held, yaw: 90, reduced: true })
  const before = ['L', 'R'].map((side) => pad(side, 0, held.object))
  const turn = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), 0.21)
  const position = held.object.position.clone()
  held.constrain = (worldPos, worldRotation) => {
    close(worldPos.distanceTo(position), 0)
    worldPos.x -= 0.054
    worldRotation.premultiply(turn)
  }
  tick()
  close(held.object.position.x, position.x - 0.054)
  close(before[0].distanceTo(pad('L', 0, held.object)), 0)
  close(before[1].distanceTo(pad('R', 0, held.object)), 0)
  lengths()
})
