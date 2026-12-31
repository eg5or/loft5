// Optional development probe. Use only a pack generated from your own plan.
// Chromium has no network access; all requests are handled by this test fixture.
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { finishes } from '../dist/effects-bake.js'

const root = fileURLToPath(new URL('../', import.meta.url))
const origin = 'https://loft5.invalid'

export async function auditPack(dir) {
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json')))
  if (manifest.schema !== 'loft5.pack/1') throw Error('Unsupported asset pack')
  const files = new Set(['geometry.bin'])
  for (const entry of manifest.finishes) {
    const { kind, size, codec, file } = entry
    if (
      !Object.hasOwn(finishes, kind) ||
      !['uastc', 'etc1s'].includes(codec) ||
      ![128, 192, 252, 360].includes(size) ||
      file !== kind + '-' + codec + '.ktx2'
    )
      throw Error('Invalid map')
    files.add(file)
  }
  const module = await build({
    stdin: {
      contents:
        "export * from './bin/pack-loader.mjs';export {finishMap} from './dist/effects-bake.js';export * as T from 'three'",
      resolveDir: root,
    },
    format: 'esm',
    bundle: true,
    write: false,
  })
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ offline: true })
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url()),
        file = url.pathname.slice(1)
      if (url.origin !== origin) return route.abort()
      if (!file) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
      if (file === 'loader.js')
        return route.fulfill({ contentType: 'application/javascript', body: module.outputFiles[0].text })
      if (files.has(file)) return route.fulfill({ path: join(dir, file) })
      if (['basis_transcoder.js', 'basis_transcoder.wasm'].includes(file))
        return route.fulfill({ path: join(root, 'node_modules/three/examples/jsm/libs/basis', file) })
      return route.abort()
    })
    await page.goto(origin)
    const result = await page.evaluate(checkInWebGL, manifest)
    if (errors.length) throw Error(errors.join('\n'))
    return result
  } finally {
    await browser.close()
  }
}

// Runs in an isolated WebGL2 context. Render the *transcoded* texture into a
// linear RGBA8 target so GPU block loss is included in the comparison.
async function checkInWebGL(manifest) {
  const { T, finishMap, createFinishDecoder, decodeGeometry } = await import('/loader.js')
  const renderer = new T.WebGLRenderer()
  const check = () => {
    const error = renderer.getContext().getError()
    if (error) throw Error('WebGL error ' + error)
  }
  const decoder = await createFinishDecoder(renderer, '/')
  const { geometries, createMesh } = await decodeGeometry(
    manifest,
    await (await fetch('geometry.bin')).arrayBuffer(),
  )
  const solids = new T.Scene()
  const neutral = new T.MeshBasicMaterial({ side: T.DoubleSide })
  manifest.geometry.meshes.forEach((_, i) => solids.add(createMesh(i, neutral)))
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000)
  const bounds = new T.Box3().setFromObject(solids).getBoundingSphere(new T.Sphere())
  if (!Number.isFinite(bounds.radius) || !bounds.radius) throw Error('Invalid mesh bounds')
  camera.position.copy(bounds.center).addScaledVector(new T.Vector3(1, 1, 1), 2 * bounds.radius)
  camera.lookAt(bounds.center)
  camera.zoom = 1 / bounds.radius
  camera.far = bounds.radius * 6
  camera.updateProjectionMatrix()
  renderer.render(solids, camera)
  const { triangles, calls } = renderer.info.render
  check()
  for (const geometry of geometries) geometry.dispose()
  for (const mesh of solids.children) if (mesh.isInstancedMesh) mesh.dispose()
  neutral.dispose()
  const material = new T.ShaderMaterial({
    uniforms: { packedMap: { value: null } },
    vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:
      'uniform sampler2D packedMap;void main(){gl_FragColor=texelFetch(packedMap,ivec2(gl_FragCoord.xy),0);}',
    depthWrite: false,
    depthTest: false,
  })
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const maps = [],
    sums = {}
  const round = (n) => Math.round(n * 100) / 100
  const psnr = (count, error) => (error ? round(10 * Math.log10((255 * 255 * count) / error)) : null)
  const names = [
    'RGBAFormat',
    'RGBA_ASTC_4x4_Format',
    'RGBA_BPTC_Format',
    'RGBA_ETC2_EAC_Format',
    'RGBA_S3TC_DXT5_Format',
    'RGBA_PVRTC_4BPPV1_Format',
  ]
  for (const entry of manifest.finishes) {
    const { size, kind, codec } = entry
    const base = finishMap(kind, size)
    const texture = await decoder.decode(entry, await (await fetch(entry.file)).arrayBuffer())
    if (texture.colorSpace !== T.NoColorSpace) throw Error('Unexpected color transfer')
    renderer.initTexture(texture)
    material.uniforms.packedMap.value = texture
    const target = new T.WebGLRenderTarget(size, size, { depthBuffer: false })
    renderer.setRenderTarget(target)
    renderer.render(quad, camera)
    const pixels = new Uint8Array(size * size * 4)
    renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels)
    renderer.setRenderTarget(null)
    check()
    let error = 0
    for (let i = 0; i < pixels.length; i++) error += (base.image.data[i] - pixels[i]) ** 2
    const sum = (sums[codec] ??= { samples: 0, error: 0 })
    sum.samples += pixels.length
    sum.error += error
    maps.push({
      kind,
      codec,
      size,
      format: names.find((name) => T[name] === texture.format) ?? texture.format,
      psnrDb: psnr(pixels.length, error),
    })
    base.dispose()
    target.dispose()
    texture.dispose()
  }
  decoder.dispose()
  material.dispose()
  quad.geometry.dispose()
  renderer.dispose()
  return {
    calls,
    triangles,
    psnrDb: Object.fromEntries(Object.entries(sums).map(([name, s]) => [name, psnr(s.samples, s.error)])),
    maps,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw Error('Usage: node tools/pack-audit.mjs BUNDLE_DIR')
  console.log(JSON.stringify(await auditPack(process.argv[2])))
}
