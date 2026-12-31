import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'

// Bundle once during development. Exporting plans later is a plain data operation.
const script = await build({
  entryPoints: ['tools/player.mjs'],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  legalComments: 'inline',
  target: 'es2022',
})
const license =
  (await readFile('node_modules/three/LICENSE', 'utf8')) +
  '\nLOFT5\n' +
  (await readFile('LICENSE', 'utf8')) +
  '\nRapier 3D · Dimforge\n' +
  (await readFile('node_modules/@dimforge/rapier3d-compat/LICENSE', 'utf8'))
const shell = await readFile('tools/player.html', 'utf8')
const html = shell.replace(
  '<!--PLAYER-->',
  () => '<!--\n' + license + '\n-->\n<script>' + script.outputFiles[0].text + '</script>',
)
await writeFile('dist/player.html', html)
