import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { compile } from '../dist/world.js'
import { socketPoint, bodyContacts } from '../dist/contacts.js'
import { createBody } from '../dist/body.js'
import { carryClearance } from '../dist/clearance.js'
import { hand } from '../dist/grip.js'
import { wardrobe } from '../dist/garment.js'
import { release } from '../dist/scene.js'

const close = (actual, expected, tol = 0.00001) =>
  assert.ok(Math.abs(actual - expected) < tol, actual + ' vs ' + expected)
function layout(objects = [], props = []) {
  return {
    version: 1,
    units: 'm',
    height: 2.9,
    style: 'residence',
    spawn: { at: [2, 2], yaw: 0 },
    rooms: [
      { id: 'south', at: [0, 0], size: [4, 4] },
      { id: 'north', at: [0, -4], size: [4, 4] },
      { id: 'east', at: [4, 0], size: [4, 4] },
    ],
    doors: [
      { id: 'one', between: ['south', 'north'], at: [2, 0], width: 1.04 },
      { id: 'two', between: ['south', 'east'], at: [4, 2], width: 0.92 },
    ],
    objects,
    props,
  }
}
function rig(t, w) {
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(64, 1.4, 0.035, 180)
  const body = createBody(scene, camera, w)
  const frame = {
    x: w.position.x,
    z: w.position.z,
    y: 0,
    yaw: 0,
    pitch: 0,
    grounded: true,
    muted: true,
    floor: w.floorAt,
  }
  const part = (name) => body.root.getObjectByName(name)
  function update(changes = {}, frames = 1, dt = 1 / 60) {
    Object.assign(frame, changes)
    Object.assign(w.position, { x: frame.x, z: frame.z })
    for (let i = 0; i < frames; i++) body.update(dt, frame)
    scene.updateMatrixWorld(true)
    for (const s of ['.L', '.R']) {
      const length = (a, b) => part(a + s).position.distanceTo(part(b + s).position)
      close(length('sleeve', 'forearm'), 0.32)
      close(length('forearm', 'palm'), 0.275)
      close(length('thigh', 'shin'), 0.44)
      close(length('shin', 'shoe'), 0.435)
    }
  }
  update({}, 1, 0)
  t.after(() => {
    body.dispose()
    release(scene)
  })
  return { part, update, camera, scene }
}
test('door contact follows the animated recess from both rooms and reaches the fixed control when hidden', () => {
  const w = compile(layout())
  const p = new T.Vector3(),
    ray = new T.Vector3(1, 1, 1)
  for (const d of w.doors) {
    const axis = d.alongX ? 'x' : 'z',
      across = d.alongX ? 'z' : 'x'
    for (const sign of [-1, 1]) {
      w.position[across] = d.closed[across] + sign * 0.72
      for (const progress of [0, 0.16, 0.5, 0.75, 1]) {
        d.progress = progress
        w.update(0)
        socketPoint(w, d.id, ray, p)
        const a = d.bounds[d.alongX ? 'width' : 'depth']
        close(p[axis], d.closed[axis] - d.width / 2 + (progress === 1 ? -0.031 : a * (1 - 0.085 / d.width)))
        close(p[across], d.closed[across] + sign * (progress === 1 ? 0.062 : 0.051))
      }
    }
  }
})
test('drawer and fridge handles stay attached in rotated layouts', () => {
  const ray = new T.Vector3(),
    p = new T.Vector3()
  for (const yaw of [0, 90, 180, 270]) {
    const w = compile(
      layout([
        { id: 'drawer', type: 'cabinet', at: [1, 1], size: [0.8, 0.89, 0.53], yaw },
        { id: 'cold', type: 'box', asset: 'appliance.fridge', at: [3, 3], size: [0.82, 1.9, 0.68], yaw },
      ]),
    )
    const radians = (yaw * Math.PI) / 180
    for (const progress of [0, 0.5, 1]) {
      w.drawers[0].progress = progress
      socketPoint(w, 'drawer', ray, p)
      const depth = 0.53 * (0.518 + 0.74 * progress) + 0.025
      close(p.x, 1 - depth * Math.sin(radians))
      close(p.y, 0.89 * 0.746)
      close(p.z, 1 + depth * Math.cos(radians))
      const fridge = w.devices.stations.get('cold')
      fridge.progress = progress
      const points = [-1, 1].map((side) =>
        socketPoint(
          w,
          'cold',
          ray.set(3 + side * Math.cos(radians), 1, 3 + side * Math.sin(radians)),
          new T.Vector3(),
        ),
      )
      const y = 1.52 * progress
      close(
        points[0].distanceTo(points[1]),
        2 * (0.82 * (0.493 - 0.424 * Math.cos(y)) + 0.68 * 0.072 * Math.sin(y)),
      )
    }
  }
})
test('low reach bends knees and torso then recentres, reachable handles stay under the index pad', (t) => {
  const w = compile(layout([{ id: 'drawer', type: 'cabinet', at: [2.12, 1.24], size: [0.8, 1.22, 0.55] }]))
  const { part, update, camera } = rig(t, w)
  const reach = new T.Vector3(2.03, 1.02, 1.513)
  const start = part('hips').position.y
  update({ reach, reachId: 'drawer', pitch: -53 }, 45)
  assert.ok(start - part('hips').position.y > 0.058)
  assert.ok(part('jacket').rotation.x < -0.27)
  const palm = part('palm.R')
  const actual = palm.localToWorld(palm.userData.pads[0].clone())
  const wanted = socketPoint(w, 'drawer', reach, new T.Vector3())
  close(wanted.distanceTo(actual), 0, 0.005)
  update({ reach: undefined, pitch: 0 }, 80)
  close(part('hips').position.y, start, 0.0002)
  update({ reach, reduced: true, pitch: -53 }, 30)
  close(camera.position.y, 1.59)
})
test('crouching and backing into a side wall keeps elbows, hands and knees on this side', (t) => {
  const w = compile(layout()),
    { part, update } = rig(t, w)
  for (const yaw of [0, 35, 90, 170, 235, 270, 333]) {
    update({ x: 0.273, z: 1, crouch: 1, pitch: -68, yaw }, 30)
    for (const name of ['forearm.L', 'forearm.R', 'palm.L', 'palm.R', 'shin.L', 'shin.R']) {
      const x = part(name).getWorldPosition(new T.Vector3()).x
      assert.ok(x > 0.043, name + ' x=' + x + ' yaw=' + yaw)
    }
  }
  const c = bodyContacts(w)
  c.begin(0.273, 0, 1, 0)
  const p = new T.Vector3(-0.455, 1, 0)
  assert.ok(c.avoid(p, 0.064) > 0)
  assert.ok(p.x > -0.19)
})
test('an inverted vessel changes hands in sequence without spinning either wrist through a half turn', (t) => {
  const root = new T.Group(),
    clothes = wardrobe()
  const hands = [-1, 1].map((side) => hand(root, clothes, side))
  const held = { kind: 'bottle', size: [0.082, 0.27, 0.082] }
  const tilt = new T.Quaternion(),
    axis = new T.Vector3(1, 0, 0)
  for (const sign of [-1, 1]) {
    const changed = [false, false]
    for (let i = 0; i <= 170; i++) {
      tilt.setFromAxisAngle(axis, (i * sign * Math.PI) / 180)
      for (const [j, h] of hands.entries()) {
        h.fit(held, 0, tilt, 1)
        if (h.grip.release > 0.89) changed[j] = true
        assert.ok(h.grip.rotation.angleTo(new T.Quaternion()) < 2.1)
      }
      assert.equal(hands[0].grip.release * hands[1].grip.release, 0)
    }
    assert.deepEqual(changed, [true, true])
  }
  const scene = new T.Scene()
  scene.add(root)
  t.after(() => release(scene))
})
test('carry sweep honours open fridge doors and additional loose objects without mutating their pose', () => {
  const w = compile(
    layout(
      [{ id: 'cold', type: 'box', asset: 'appliance.fridge', at: [2, 0.5], size: [0.8, 1.9, 0.7] }],
      [
        { id: 'cup', kind: 'mug', size: [0.13, 0.1, 0.093], at: [2, 2.4] },
        { id: 'bottle', kind: 'bottle', size: [0.08, 0.27, 0.08], at: [2, 1.46] },
      ],
    ),
  )
  const eye = new T.Vector3(2, 1.25, 2)
  const resolve = carryClearance(w, eye)
  assert.ok(w.take('cup'))
  const pos = new T.Vector3(2, 1.18, 0.44)
  assert.ok(w.toggle('cold'))
  w.update(1)
  resolve(pos, new T.Quaternion())
  assert.ok(pos.z > 0.5 + 0.35 + 0.4 + 0.045)
  eye.set(2, 0.2, 2)
  resolve(pos.set(2, 0.19, 1.45), new T.Quaternion())
  assert.ok(pos.z > 1.54)
  close(w.props[1].z, 1.46)
})

test('camera and book transfers never release both sides or invert the shutter wrist during inspection', (t) => {
  const root = new T.Group(),
    clothes = wardrobe()
  const hands = [-1, 1].map((side) => hand(root, clothes, side))
  const axis = new T.Vector3(1, 0, 0),
    identity = new T.Quaternion(),
    tilt = new T.Quaternion()
  for (const kind of ['camera', 'book']) {
    const item = { kind, size: kind === 'camera' ? [0.153, 0.107, 0.137] : [0.245, 0.047, 0.293] }
    for (let i = 0; i <= 175; i++) {
      tilt.setFromAxisAngle(axis, (i * Math.PI) / 180)
      for (const h of hands) h.fit(item, 0, tilt, 1)
      assert.ok(hands[0].grip.release * hands[1].grip.release === 0)
      if (kind === 'camera') assert.ok(hands[1].grip.rotation.angleTo(identity) < 2.1)
      else if (i === 60) assert.ok(hands.every((h) => h.grip.release === 0))
    }
  }
  const scene = new T.Scene()
  scene.add(root)
  t.after(() => release(scene))
})

test('picking up at floor level solicits the legs, settles and respects reduced motion', (t) => {
  const w = compile(layout())
  const { scene, update, camera, part } = rig(t, w)
  const object = new T.Group()
  object.position.set(1.95, 0.072, 1.58)
  scene.add(object)
  const held = { object, kind: 'mug', size: [0.132, 0.099, 0.094] }
  const start = part('hips').position.y
  update({ held }, 5)
  assert.ok(start - part('hips').position.y > 0.13)
  assert.ok(part('jacket').rotation.x < -0.19)
  update({}, 90)
  close(part('hips').position.y, start, 0.0006)
  update({ held: undefined }, 20)
  object.position.set(1.95, 0.072, 1.58)
  update({ held, reduced: true }, 5)
  close(camera.position.y, 1.59)
})
