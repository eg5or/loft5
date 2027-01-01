import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Library } from '../dist/collection-mesh.js'
import { seating } from '../dist/collection-fabric.js'
import { release } from '../dist/scene.js'

const sofa = {
  id: 'couch',
  type: 'sofa',
  asset: 'sofa.lagoon',
  size: [2.82, 0.88, 1.07],
  at: [0, 0],
  material: 'boucle',
  pillows: 4,
  blanket: true,
}
const chair = {
  id: 'chair',
  type: 'sofa',
  asset: 'chair.cloud',
  size: [0.89, 0.85, 0.89],
  at: [0, 0],
  material: 'leather',
}

function sample(scene, library, options) {
  const parent = new T.Group()
  scene.add(parent)
  seating(library.batch(parent, options))
  const parts = new Map()
  let triangles = 0,
    draws = 0
  parent.traverse((node) => {
    if (!node.isMesh) return
    const { geometry, material } = node
    for (const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite))
    parts.set(material.name, node)
    triangles += geometry.index.count / 3
    draws++
  })
  return { parts, triangles, draws }
}

test('the cloth atlas is shared within a scene, independent of plain finishes and freed once', () => {
  const library = new Library({ plan: { seed: 11 } })
  const scene = new T.Scene()
  const a = sample(scene, library, sofa)
  const b = sample(scene, library, { ...sofa, id: 'other', blanket: false })
  const cushions = a.parts.get('loft5/velvet')
  const map = cushions.material.map
  assert.equal(map, a.parts.get('loft5/wool').material.map)
  assert.equal(map, b.parts.get('loft5/velvet').material.map)
  for (const key of ['wool', 'velvet', 'boucle']) assert.equal(library.material(key).map, null)
  assert.ok(a.draws <= 4 && a.triangles < 16000)
  assert.equal(map.image.data.byteLength, 512 * 256 * 4)
  assert.ok(map.generateMipmaps)
  assert.equal(map.colorSpace, T.SRGBColorSpace)
  const uv = cushions.geometry.attributes.uv
  const patches = new Set()
  for (let i = 0; i < uv.count; i++) {
    const x = uv.getX(i) * 512,
      y = uv.getY(i) * 256
    assert.ok(x < 256 && y < 256 && x % 128 >= 6 && x % 128 <= 122 && y % 128 >= 6 && y % 128 <= 122)
    patches.add(Math.floor(x / 128) + 2 * Math.floor(y / 128))
  }
  assert.equal(patches.size, 4)
  let freed = 0
  map.addEventListener('dispose', () => freed++)
  release(scene)
  assert.equal(freed, 1)
})

test('walnut stiles stay proud of the leather during seating, with no change to the frame', () => {
  const scene = new T.Scene()
  const library = new Library({ plan: { seed: 11 } })
  const a = sample(scene, library, chair)
  assert.ok(a.draws <= 2 && a.triangles < 7500)
  const skin = a.parts.get('loft5/leather').geometry.attributes.position
  const frame = a.parts.get('loft5/walnut').geometry.attributes.position
  const rest = skin.array.slice(),
    frameRest = frame.array.slice()
  const cam = new T.PerspectiveCamera()
  library.world.seat = 'chair'
  for (let i = 0; i < 30; i++) for (const step of library.steps) step(1 / 30, cam)
  assert.ok(rest.some((n, i) => n - skin.array[i] > 0.014))
  assert.deepEqual(frame.array, frameRest)
  for (let i = 0; i < skin.count; i++) assert.ok(Math.abs(skin.getX(i)) < chair.size[0] / 2 - 0.005)
  release(scene)
})
