// Stage only the public landing page and the four self-contained viewers.
import { readFile, mkdir, writeFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
const out = process.argv[2] ?? 'site-dist'
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
await mkdir(out, { recursive: true })
await mkdir(join(out, 'media'), { recursive: true })
const files = [
  'index.html',
  'main.css',
  'page.js',
  'mark.svg',
  ...['day', 'residence', 'night', 'gallery', 'studio', 'cover'].map((name) => 'media/' + name + '.jpg'),
]
for (const name of files) await copyFile('site/' + name, join(out, name))
const page = await readFile(join(out, 'index.html'), 'utf8')
if (!page.includes('/download/v' + version + '/LOFT5-offline-' + version + '.zip'))
  throw Error('Update the release links')
for (const scene of ['LOFT5', 'Architecture', 'Studio', 'Twin']) {
  const name = scene + '.html'
  const html = await readFile('demo-dist/' + name, 'utf8')
  if (!html.includes('THREE') && !html.includes('three.js')) throw Error('Missing engine in ' + name)
  for (const license of [
    'LICENSE',
    'node_modules/three/LICENSE',
    'node_modules/@dimforge/rapier3d-compat/LICENSE',
  ]) {
    if (!html.includes((await readFile(license, 'utf8')).trim()))
      throw Error('Missing ' + license + ' in ' + name)
  }
  await writeFile(join(out, name), html)
}
await writeFile(join(out, '.nojekyll'), '')
console.log('Public demo ready in ' + out)
