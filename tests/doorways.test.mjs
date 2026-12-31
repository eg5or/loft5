import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { buildScene, release } from '../dist/scene.js'
import { compile } from '../dist/world.js'

const example = (name) => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url)))
const outlined = {
  version: 1,
  units: 'm',
  height: 3,
  spawn: { at: [1, 2], yaw: 90 },
  rooms: [
    {
      id: 'a',
      at: [0, 0],
      size: [4, 4],
      outline: [
        [0, 0],
        [3, 0],
        [4, 1],
        [4, 4],
        [0, 4],
      ],
    },
    { id: 'b', at: [4, 0], size: [4, 4] },
  ],
  doors: [{ id: 'passage', between: ['a', 'b'], at: [4, 2], width: 1 }],
  objects: [],
}

const cases = { atelier: example('atelier'), residence: example('residence'), outlined }
for (const [name, plan] of Object.entries(cases)) {
  test(`${name}: jambs and lintels preserve the opening and cover plaster and skirting`, () => {
    const world = compile(plan)
    for (const door of world.doors) door.open = true
    world.update(1)
    const { scene } = buildScene(world)
    try {
      scene.updateMatrixWorld(true)
      // Raycaster ignores visibility, including the retracted panel's hidden parent.
      const meshes = []
      scene.traverseVisible((node) => {
        if (node.isMesh) meshes.push(node)
      })
      const failures = {}
      assert.ok(world.doors.length)
      for (const door of world.doors) {
        const { id, width, height, alongX } = door
        const [x, z] = door.at
        const frame = scene.children.find((node) => node.userData.loftId === id)
        assert.ok(frame && world.clear(x, z), id)
        const point = (u, y, v) => (alongX ? new T.Vector3(x + u, y, z + v) : new T.Vector3(x - v, y, z + u))
        function probe(eye, target, label) {
          const direction = target.clone().sub(eye)
          const distance = direction.length()
          const ray = new T.Raycaster(eye, direction.normalize(), 0.022)
          const hits = ray.intersectObjects(meshes, false)
          const belongs = (hit) => frame.getObjectById(hit.object.id)
          const backing = hits.find((hit) => !belongs(hit))
          const where = `${id} from ${eye.toArray()} to ${target.toArray()}`
          // Keep the first failure for each part so a skirting defect cannot mask a lintel defect.
          if (!hits.length || !belongs(hits[0])) failures[label] ??= `Expected frame first at ${where}`
          else if (Math.abs(hits[0].distance - distance) > 1e-5)
            failures[label] ??= `Opening shifted at ${where}`
          else if (!backing || backing.distance - hits[0].distance < 0.01 - 1e-6)
            failures[label] ??= `Expected at least 10 mm of backing clearance at ${where}`
        }
        // Check both rooms' half-walls. At floor level a horizontal ray isolates the skirting.
        for (const v of [-0.03, -0.01, 0.01, 0.03]) {
          for (const side of [-1, 1]) {
            probe(point(0, 0.045, v), point((side * width) / 2, 0.045, v), 'skirting')
          }
          for (const offset of [-0.18, 0, 0.18]) {
            const eye = point(0, 1.59, offset)
            for (const side of [-1, 1]) probe(eye, point((side * width) / 2, 1.59, v), 'jamb')
            probe(eye, point(0, height, v), 'lintel')
          }
        }
      }
      assert.deepEqual(failures, {})
    } finally {
      release(scene)
    }
  })
}

test('casings respect the end of a shared segment, narrow piers and touching apertures', () => {
  for (const spacing of [0, 0.008, 0.035, 0.11, 0.16]) {
    const plan = structuredClone(outlined)
    plan.doors = [0, 1].map((i) => ({
      ...plan.doors[0],
      id: 'bay' + i,
      at: [4.0000002, 1.54 + i * (1 + spacing)],
      open: true,
    }))
    const { scene } = buildScene(compile(plan))
    try {
      scene.updateMatrixWorld(true)
      const bounds = plan.doors.map(({ id }) => {
        const box = new T.Box3()
        scene.children
          .find((node) => node.userData.loftId === id)
          .traverseVisible((node) => {
            if (node.isMesh) box.expandByObject(node, true)
          })
        assert.ok(Number.isFinite(box.min.z + box.max.z))
        return box
      })
      assert.ok(bounds[0].min.z >= 1 - 1e-6)
      assert.ok(bounds[0].max.z <= bounds[1].min.z + 1e-6, 'neighbouring trims overlap')
    } finally {
      release(scene)
    }
  }
})

test('handle remains rigid at the sliding edge until it disappears into the pocket', () => {
  const world = compile(cases.residence)
  const { scene, sync } = buildScene(world)
  try {
    for (const door of world.doors) {
      const frame = scene.children.find((n) => n.userData.loftId === door.id)
      for (const p of [0, 0.2, 0.5, 0.72, 0.95, 1]) {
        door.progress = p
        world.update(0)
        sync()
        scene.updateMatrixWorld(true)
        const width = door.alongX ? door.bounds.width : door.bounds.depth
        let seen = 0
        frame.traverseVisible((node) => {
          if (node.userData.surface !== 'brass') return
          seen++
          const bounds = new T.Box3().setFromObject(node, true)
          const axis = door.alongX ? 'x' : 'z'
          assert.ok(Math.abs(bounds.max[axis] - bounds.min[axis] - 0.034) < 1e-5)
          assert.ok(
            Math.abs(
              bounds.getCenter(new T.Vector3())[axis] - (door.closed[axis] - door.width / 2 + width - 0.085),
            ) < 1e-5,
          )
        })
        assert.equal(seen, width > 0.068 ? 2 : 0)
      }
    }
  } finally {
    release(scene)
  }
})
