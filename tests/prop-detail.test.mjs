import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Scene, Texture } from 'three'
import { makeProp, propAtlas } from '../dist/models.js'
import { release } from '../dist/scene.js'

const items = [
  { id: 'notes', kind: 'book', size: [0.163, 0.038, 0.249], color: '#456569' },
  { id: 'film', kind: 'camera', size: [0.178, 0.105, 0.151] },
  { id: 'cup', kind: 'mug', size: [0.127, 0.092, 0.09], color: '#a85235' },
  { id: 'jar', kind: 'bottle', size: [0.084, 0.282, 0.077] },
]
const draws = { book: 2, camera: 2, mug: 5, bottle: 6 }

test('a shared print sheet preserves vertex tints, grip geometry and vessel indices without a DOM', () => {
  assert.equal(propAtlas(), undefined)
  const scene = new Scene()
  const atlas = new Texture()
  let released = 0
  atlas.addEventListener('dispose', () => released++)
  for (const spec of items) {
    const plain = makeProp(spec)
    const printed = makeProp(spec, atlas)
    scene.add(plain, printed)
    assert.equal(printed.children.length, draws[spec.kind])
    assert.ok(printed.children.some((mesh) => mesh.material.map === atlas))
    for (const [i, mesh] of printed.children.entries()) {
      const base = plain.children[i]
      const { uv, position, color } = mesh.geometry.attributes
      assert.equal(base.material.map, null)
      assert.deepEqual(position.array, base.geometry.attributes.position.array)
      assert.deepEqual(color?.array, base.geometry.attributes.color?.array)
      assert.equal(uv.count, position.count)
      assert.ok(uv.array.every((n) => n >= 0 && n <= 1))
      if (mesh.material.map) {
        assert.equal(mesh.material.map, atlas)
        assert.notDeepEqual(uv.array, base.geometry.attributes.uv.array)
      }
    }
    if (spec.kind === 'bottle') {
      assert.equal(printed.children[0].geometry.type, 'LatheGeometry')
      assert.equal(printed.children[0].material.map, null)
      assert.equal(printed.children[1].position.y, spec.size[1] * 0.45)
    }
    if (spec.kind === 'mug') assert.equal(printed.children[2].material.map, null)
  }
  release(scene)
  assert.equal(released, 1)
})

test('portable ink renders in the original draw budget and detaches on release', {
  skip: process.env.LOFT5_BROWSER_TESTS !== '1',
}, async (t) => {
  const { build } = await import('esbuild')
  const { chromium } = await import('playwright')
  const bundle = await build({
    stdin: {
      contents: `export { Scene, PerspectiveCamera, WebGLRenderer } from 'three'
        export { makeProp, propAtlas } from './src/models.ts'
        export { release, releaseLighting } from './src/scene.ts'`,
      resolveDir: fileURLToPath(new URL('../', import.meta.url)),
    },
    bundle: true,
    write: false,
    globalName: 'rig',
  })
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true })
  const errors = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const results = await page.evaluate((specs) => {
    const scene = new rig.Scene()
    const camera = new rig.PerspectiveCamera(45, 1, 0.01, 2)
    camera.position.z = 1
    const renderer = new rig.WebGLRenderer()
    const map = rig.propAtlas()
    for (const spec of specs) scene.add(rig.makeProp(spec, map))
    renderer.render(scene, camera)
    const uploaded = renderer.properties.has(map)
    const calls = renderer.info.render.calls
    rig.releaseLighting(scene, renderer)
    rig.release(scene)
    const detached = !renderer.properties.has(map)
    renderer.dispose()
    return { uploaded, calls, detached }
  }, items)
  assert.deepEqual(errors, [])
  assert.deepEqual(results, { uploaded: true, calls: 15, detached: true })
})
