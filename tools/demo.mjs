import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const read = (file) => readFile(new URL(file, root), 'utf8')
const [template, license, bundle] = await Promise.all([
  read('index.html'),
  readFile(new URL('../LICENSE', import.meta.resolve('three')), 'utf8').then(
    async (text) =>
      text + '\nRapier 3D · Dimforge\n' + (await read('node_modules/@dimforge/rapier3d-compat/LICENSE')),
  ),
  build({
    absWorkingDir: fileURLToPath(root),
    entryPoints: ['examples/demo.ts', 'examples/demo.css'],
    outdir: 'demo-dist',
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    charset: 'utf8',
    legalComments: 'inline',
    minify: true,
    write: false,
  }),
])

// Insert using callbacks so dollar signs in the generated code stay literal.
function inline(html, tag, extension, element) {
  const file = bundle.outputFiles.find((item) => item.path.endsWith(extension))
  if (!file || !html.includes(tag)) throw Error('Missing demo entry ' + tag)
  return html.replace(tag, () => `<${element}>${file.text}</${element}>`)
}

if (bundle.outputFiles.length !== 2) throw Error('Offline demo needs self-contained JS and CSS')
const styled = inline(template, '<link rel="stylesheet" href="/examples/demo.css" />', '.css', 'style')
const html = inline(styled, '<script type="module" src="/examples/demo.ts"></script>', '.js', 'script')
await mkdir(new URL('demo-dist/', root), { recursive: true })
await writeFile(new URL('demo-dist/LOFT5.html', root), `${html}\n<!-- three.js\n${license}\n-->\n`)
console.log('Offline demo built in demo-dist/LOFT5.html')
