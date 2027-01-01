import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Box3, Group, Scene } from 'three'
import { compile } from '../dist/index.js'
import { Library } from '../dist/collection-mesh.js'
import { curtains, wallOffset, wallPrint } from '../dist/collection-room.js'
import { wall } from '../dist/layout.js'
import { release } from '../dist/scene.js'

function setup(t) {
  const plan = JSON.parse(readFileSync(new URL('../examples/residence.json', import.meta.url)))
  const lib = new Library(compile(plan))
  const scene = new Scene()
  t.after(() => release(scene))
  const sofa = plan.objects.find((o) => o.id === 'linen')
  const anchor = new Group()
  scene.add(anchor)
  function attach(item) {
    const distance = wallOffset(lib, item)
    if (!distance) return
    wallPrint(lib.batch(anchor, item), distance)
    return scene.children.find((child) => child.userData.wallPrint)
  }
  return { plan, sofa, attach, scene, lib }
}

test('wall framing and battens share three draws and clear the plinth, sofa and ceiling', (t) => {
  const { sofa, attach, plan } = setup(t)
  const frame = attach(sofa)
  assert.equal(frame.userData.zone, 'living')
  assert.equal(frame.children.length, 3)
  const box = new Box3().setFromObject(frame)
  assert.ok(box.min.x >= sofa.at[0] - sofa.size[0] / 2)
  assert.ok(box.max.x <= sofa.at[0] + sofa.size[0] / 2)
  assert.ok(box.min.y > 0.09 && box.min.y < 0.15 && box.max.y < plan.height)
  assert.ok(box.min.z >= wall - 1e-6 && box.max.z < sofa.at[1] - sofa.size[2] / 2)
  const art = frame.children.find((m) => m.geometry.type === 'PlaneGeometry')
  assert.ok(new Box3().setFromObject(art).min.y > sofa.size[1])
})

test('wall art skips glazing and drops battens when space behind the sofa is tight', (t) => {
  const { sofa, attach } = setup(t)
  const atWall = sofa.size[2] / 2 + wall + 0.024
  assert.equal(attach({ ...sofa, at: [atWall, 1.65], yaw: 270 }), undefined)
  const frame = attach({ ...sofa, at: [sofa.at[0], atWall] })
  assert.ok(new Box3().setFromObject(frame).min.y > sofa.size[1])
})

test('both drape hems clear the floor, independent of the window sill height', (t) => {
  const { scene, lib, plan } = setup(t)
  const window = plan.windows.find((w) => w.id === 'park')
  const base = new Group()
  base.name = window.id
  base.position.y = window.sill + window.height / 2
  scene.add(base)
  curtains(scene, lib)
  scene.updateMatrixWorld(true)
  assert.equal(base.children.length, 2)
  for (const drape of base.children) {
    const bounds = new Box3().setFromObject(drape)
    assert.ok(bounds.min.y > 0 && bounds.min.y < 0.02)
    assert.ok(bounds.max.y < plan.height)
  }
})
