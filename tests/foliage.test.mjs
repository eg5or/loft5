import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, PerspectiveCamera, Vector3 } from 'three'
import { Library } from '../dist/collection-mesh.js'
import { leafy } from '../dist/collection-plants.js'

for (const species of ['strelitzia', 'banana']) {
  test(species + ' keeps the petioles and folded blades together in one canopy draw', () => {
    const o = { id: 'bird', asset: 'plant.' + species, size: [0.51, 2.1, 0.51], at: [3, 3] }
    const plan = {
      seed: 2417,
      height: 3,
      objects: [o],
      rooms: [{ id: 'room', at: [0, 0], size: [6, 6] }],
    }
    const world = { plan, revision: 0 }
    const lib = new Library(world)
    const group = new Group()
    leafy(lib.batch(group, o))
    const pivot = group.children.find((g) => g.isGroup && g.position.y > 0)
    assert.equal(pivot.children.length, 1)
    const g = pivot.children[0].geometry
    assert.ok(g.index.count / 3 <= 3416)
    const { position, color, normal } = g.attributes
    for (const attr of [position, color, normal]) assert.ok(attr.array.every(Number.isFinite))
    const point = (i) => new Vector3().fromBufferAttribute(position, i)
    // Each petiole has four rings. Each leaf has a narrow raised vein
    // and a broader longitudinal fold on either side of it.
    const rings = 4 * 7
    const blade = 14 * 9
    for (let i = 0; i < position.count; i += rings + blade) {
      const centre = point(i).lerp(point(i + 3), 0.5)
      const foot = i + rings + blade - 5
      assert.ok(centre.distanceTo(point(foot)) < 0.001)
      const rib = i + rings + 6 * 9 + 4
      assert.ok(color.getY(rib) > 1.4 * color.getY(rib + 1))
      const chord = point(rib - 4).lerp(point(rib + 4), 0.5)
      assert.ok(point(rib).distanceTo(chord) > 0.005)
    }
    const original = position.array.slice()
    const camera = new PerspectiveCamera()
    function move(x) {
      o.at = [x, 3]
      world.revision++
      for (const step of lib.steps) step(1 / 60, camera)
    }
    move(0.35)
    assert.ok(g.boundingBox.min.x > -0.28)
    assert.ok(g.boundingBox.max.x > 0.45)
    move(3)
    assert.deepEqual(position.array, original)
  })
}

test('the soil remains matte, recessed and visible when the bark detail disappears', () => {
  const o = { id: 'fig', asset: 'plant.ficus', size: [0.604, 2.119, 0.604], at: [1, 2], material: 'ceramic' }
  const plan = { seed: 8197, height: 3, objects: [o], rooms: [{ id: 'room', at: [0, 0], size: [8, 8] }] }
  const lib = new Library({ plan, revision: 0 })
  const group = new Group()
  const b = lib.batch(group, o)
  leafy(b)
  const meshes = b.build()
  const pot = meshes.get('ceramic')
  const soil = meshes.get('plaster')
  const chips = group.children.find((g) => g.isGroup && g.position.y === 0)
  assert.ok(soil.material.roughness > 0.8)
  const maxY = pot.geometry.boundingBox.max.y
  const bed = soil.geometry.boundingBox
  assert.ok(bed.min.y > 0.9 * maxY && bed.max.y < maxY)
  assert.ok(bed.max.y - bed.min.y > 0.003)
  assert.ok(soil.geometry.attributes.normal.getY(0) > 0.95)
  const camera = new PerspectiveCamera()
  camera.position.set(6, 1, 6)
  for (const step of lib.steps) step(1 / 60, camera)
  assert.ok(!chips.visible && soil.visible && soil.parent === group)
})
