import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { Library } from '../dist/collection-mesh.js'
import { seating, bed, saddlePad, makePillow } from '../dist/collection-fabric.js'
import { release } from '../dist/scene.js'

function furnish(t, asset, size, pillows = 0) {
  const sleeping = asset === 'bed.platform'
  const scene = new T.Scene()
  t.after(() => release(scene))
  const world = { plan: { seed: 11 } }
  const lib = new Library(world)
  const build = sleeping ? bed : seating
  build(lib.batch(scene, {
    asset, size, pillows, blanket: true, id: asset, at: [0, 0],
    material: sleeping ? 'walnut' : 'boucle',
    type: sleeping ? 'box' : 'sofa',
  }))
  const parts = new Map()
  let triangles = 0
  scene.traverse((node) => {
    if (!node.isMesh) return
    parts.set(node.material.name, node)
    triangles += node.geometry.index.count / 3
  })
  const camera = new T.PerspectiveCamera()
  const settle = (seat) => {
    world.seat = seat
    for (let i = 0; i < 55; i++) for (const step of lib.steps) step(1 / 30, camera)
  }
  return { parts, triangles, settle }
}

test('welt, folded edges and tufted panels form one closed shell', () => {
  for (const [size, face] of [
    [[0.84, 0.21, 0.76], 'seat'],
    [[0.72, 0.54, 0.23], 'back'],
    [[1.45, 0.13, 1.57], 'duvet'],
  ]) {
    const anchors = []
    const buttons = face === 'back'
    const g = saddlePad(...size, { phase: 1.7, face, buttons, leather: buttons, anchors })
    const { position, normal, color } = g.attributes
    for (const attr of [position, normal, color]) assert.ok(attr.array.every(Number.isFinite))
    assert.ok(Math.max(...color.array) - Math.min(...color.array) > 0.5)
    assert.equal(anchors.length, face === 'back' ? 3 : 0)
    const edges = new Set()
    const { array } = g.index
    for (let i = 0; i < array.length; i++) {
      const a = array[i],
        b = array[i % 3 === 2 ? i - 2 : i + 1]
      assert.notEqual(a, b)
      const key = a * position.count + b
      assert.ok(!edges.has(key))
      edges.add(key)
    }
    for (const key of edges) {
      const a = Math.floor(key / position.count)
      assert.ok(edges.has((key % position.count) * position.count + a))
    }
    g.dispose()
  }
})

test('pillow fronts and backs meet on the same pinched contour at small and large sizes', () => {
  for (const size of [0.26, 0.52, 0.78]) {
    const parts = makePillow(size, size * 0.78, size * 0.4, size * 3, 1)
    const [back, front] = parts.map((p) => p.attributes.position)
    const n = Math.sqrt(front.count)
    const a = new T.Vector3(), b = new T.Vector3()
    for (let i = 0; i < n; i++) {
      for (const [x, y] of [[i, 0], [i, n - 1], [0, i], [n - 1, i]]) {
        a.fromBufferAttribute(front, y * n + x)
        b.fromBufferAttribute(back, y * n + n - 1 - x)
        assert.ok(a.distanceTo(b) < 1e-6)
      }
    }
    for (const g of parts) g.dispose()
  }
})

test('the wool throw clears both the top and the rolled lip on different furniture sizes', (t) => {
  const ray = new T.Raycaster(new T.Vector3(), new T.Vector3(0, -1, 0))
  for (const [asset, size] of [
    ['sofa.lagoon', [1.5, 0.75, 0.9]],
    ['bed.platform', [1.93, 0.61, 2.25]],
    ['bed.platform', [0.97, 0.45, 1.9]],
  ]) {
    const { parts, triangles } = furnish(t, asset, size)
    const sleeping = asset === 'bed.platform'
    assert.ok(parts.size <= 4 && triangles < (sleeping ? 9200 : 16000))
    const cushion = parts.get(sleeping ? 'loft5/linen' : 'loft5/boucle')
    const wool = parts.get('loft5/wool').geometry
    const { position, normal } = wool.attributes
    let contacts = 0, lip = 0
    for (let i = 0; i < position.count; i++) {
      if (normal.getY(i) < 0.12 || position.getY(i) < size[1] * (sleeping ? 0.8 : 0.42)) continue
      ray.ray.origin.set(position.getX(i), 2, position.getZ(i))
      const [hit] = ray.intersectObject(cushion)
      if (!hit) continue
      const gap = position.getY(i) - hit.point.y
      assert.ok(gap > 0, asset + ' intersects the throw by ' + -gap)
      if (gap < 0.015) contacts++
      if (position.getZ(i) > size[2] * 0.46) lip++
    }
    assert.ok(contacts > 5 && lip > 5)
    // A flat triangle can still slice into the bend between its endpoints.
    const p = new T.Vector3(), q = new T.Vector3()
    for (let i = 0; i < wool.index.count; i++) {
      const a = wool.index.getX(i), b = wool.index.getX(i % 3 === 2 ? i - 2 : i + 1)
      if (a > b || normal.getY(a) < 0.1 || position.getZ(a) < 0.46 * size[2]) continue
      p.fromBufferAttribute(position, a).lerp(q.fromBufferAttribute(position, b), 0.5)
      ray.ray.origin.set(p.x, 2, p.z)
      const [hit] = ray.intersectObject(cushion)
      if (hit) assert.ok(p.y > hit.point.y, asset + ' intersects the throw between vertices')
    }
  }
})

test('occupied chair deforms its throw with the seat, then restores normals and positions exactly', (t) => {
  const asset = 'chair.cloud'
  const { parts, settle } = furnish(t, asset, [0.89, 0.85, 0.89], 1)
  const samples = ['boucle', 'wool'].map((name) => {
    const { position, normal } = parts.get('loft5/' + name).geometry.attributes
    return { position, normal, rest: position.array.slice(), normals: normal.array.slice() }
  })
  settle(asset)
  for (const { position, normal, rest } of samples) {
    assert.ok(rest.some((n, i) => n - position.array[i] > 0.008))
    assert.ok(normal.array.every(Number.isFinite))
  }
  settle(null)
  for (const { position, normal, rest, normals } of samples) {
    assert.deepEqual(position.array, rest)
    assert.deepEqual(normal.array, normals)
  }
})
