import { build } from 'esbuild'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
const read = (path) => readFile(path, 'utf8')
const license =
  (await read('node_modules/three/LICENSE')) +
  '\nLOFT5\n' +
  (await read('LICENSE')) +
  '\nRapier 3D · Dimforge\n' +
  (await read('node_modules/@dimforge/rapier3d-compat/LICENSE'))
await mkdir('demo-dist', { recursive: true })
const scenes = process.argv.slice(2)
for (const name of scenes.length ? scenes : ['Twin', 'Architecture']) {
  const twin = name === 'Twin'
  const {
    outputFiles: [js],
  } = await build({
    entryPoints: [twin ? 'examples/twin.mjs' : 'examples/architecture.ts'],
    bundle: true,
    format: 'iife',
    target: 'es2022',
    minify: true,
    write: false,
    charset: 'utf8',
    legalComments: 'inline',
  })
  const awaitedCSS = twin ? await read('examples/twin.css') : ''
  const template = twin
    ? (await read('examples/twin.html')).replace('/*STYLE*/', () => awaitedCSS)
    : '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>LOFT5 · Архитектура</title><body><script>/*APP*/</script></body></html>'
  await writeFile(
    'demo-dist/' + name + '.html',
    template.replace('/*APP*/', () => js.text) + '\n<!-- three.js\n' + license + '\n-->\n',
  )
}
