// Run from the trusted, built release checkout. Never extract, install or execute archive contents.
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { gunzipSync } from 'node:zlib'

const root = new URL('../', import.meta.url)
const local = (file) => readFileSync(new URL(file, root))
const words = (s) => s.split(/\s+/)
const expected = new Set([
  'LICENSE', 'package.json', 'README.md', 'README.ru.md', 'CHANGELOG.md', 'THIRD_PARTY.md',
  'dist/diagnostics.js', 'dist/player.html', 'bin/capture-vision.swift',
  'examples/capture/rooms.svg', 'examples/capture/brief-80.json', 'examples/capture/calibration.json',
  'skills/loft5/SKILL.md',
])
function include(names, prefix, suffix) {
  for (const name of words(names)) expected.add(prefix + name + suffix)
}
include('apartment architecture atelier courtyard reading residence studio', 'examples/', '.json')
include('agent architecture atelier backend bench building capture collection contacts devices lighting pack persistence release-1 studio trial twin utilities', 'docs/', '.md')
include('architect assets character inspect interactions interior lighting materials migrate optimize photorealism qa reconstruct smart-home space twin', 'skills/loft5-', '/SKILL.md')
include('browser capture-core capture-image capture-media capture-plan capture-review capture-stereo capture library loft5 mcp pack-geometry pack-loader pack-textures pack project twin-bridge walk', 'bin/', '.mjs')
const modules = [
  'architecture-mesh architecture assets atmosphere-contact atmosphere-sky atmosphere body brief building clearance',
  'collection-art collection-fabric collection-fixtures collection-mesh collection-plants collection-room collection contacts decor-print textile',
  'devices devicesExtensions devicesFluid devicesKitchen devicesMedia devicesPrinter devicesSpill devicesState edit-props edit',
  'effects-bake effects-contact effects-post effects-surface effects-weather effects-zones effects fingers finishes furnish',
  'furniture garment grip index interiorTwin layout models motion pack-finishes performance physics portable portals runtime',
  'prop-detail scene steam steps still-life storage twin twinSandbox twinState types utilities validate world',
].join(' ')
include(modules, 'dist/', '.js')
include(modules, 'dist/', '.d.ts')

function check(ok, message) {
  if (!ok) throw Error(message)
}

// npm produces short USTAR regular-file records for this package. Reject PAX overrides,
// links, alternative numeric encodings, aliases, extra records and nonzero padding.
function unpack(bytes) {
  check(bytes[3] === 0, 'Unexpected gzip metadata')
  const tar = gunzipSync(bytes, { maxOutputLength: 32 * 1024 ** 2 })
  const zero = (b) => b.every((v) => v === 0)
  const files = new Map()
  let pos = 0
  while (pos + 512 <= tar.length) {
    const header = tar.subarray(pos, pos + 512)
    if (zero(header)) break
    const octal = (start, width) => {
      const field = header.toString('latin1', start, start + width)
      check(/^ *[0-7]+[\0 ]*$/.test(field), 'Invalid tar number')
      return parseInt(field, 8)
    }
    const sum = header.reduce((n, b, i) => n + (i >= 148 && i < 156 ? 32 : b), 0)
    check(sum === octal(148, 8), 'Invalid tar checksum')
    check(
      header[156] === 48 && zero(header.subarray(157, 257)) &&
      header.toString('latin1', 257, 262) === 'ustar' && zero(header.subarray(345)),
      'Unsupported tar entry',
    )
    const path = header.toString('latin1', 0, 100).replace(/\0+$/, '')
    const file = path.slice('package/'.length)
    check(path.startsWith('package/') && expected.has(file), 'Unexpected or unsafe archive path at byte ' + pos)
    check(!files.has(file), 'Duplicate entry ' + file)
    const mode = octal(100, 8)
    check(!(mode & 0o7022) && (file !== 'bin/loft5.mjs' || (mode & 0o100)), 'Unsafe mode for ' + file)
    const start = pos + 512
    const end = start + octal(124, 12)
    pos = Math.ceil(end / 512) * 512
    check(end > start && pos <= tar.length && zero(tar.subarray(end, pos)), 'Invalid body for ' + file)
    files.set(file, tar.subarray(start, end))
  }
  check(tar.length % 512 === 0 && pos + 1024 <= tar.length && zero(tar.subarray(pos)), 'Invalid end of archive')
  for (const name of expected) check(files.has(name), 'Missing ' + name)
  return files
}

const checks = [
  ['local path', /\/(?:Users|Volumes|home|root|private|var\/folders|tmp|mnt)\/|[a-z]:[\\/]+Users[\\/]|file:\/\/[a-z\d/]|~\//i],
  ['internal address', /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b|\b[\w-]{1,63}\.(?:local|lan)\b/i],
  ['email address', /\b[\w.+-]{1,64}@[\w.-]{1,100}\.[a-z]{2,}\b/i],
  ['credential', /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|npm_|sk-|Bearer\s+)[\w.-]{16,}|\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\./i],
  ['secret value', /\b(?:[\w-]*token|password|api[_-]?key|secret)["']?\s*[:=]\s*["'][^"'\n]{4,}["']|\bLOFT5_HA_TOKEN\s*=\s*\S|https?:\/\/[^\s/]+@/i],
]
function scan(name, content) {
  check(!content.includes('\0'), 'Binary payload in ' + name)
  for (const [reason, pattern] of checks) check(!pattern.test(content), reason + ' in ' + name)
  if (name !== 'bin/twin-bridge.mjs' && !name.endsWith('.md')) {
    check(!/\/api\/(?:services|states)\/|LOFT5_HA_TOKEN|["']entity_?id["']\s*:/i.test(content), 'Host binding in ' + name)
  }
}

function audit(archive) {
  const files = unpack(archive)
  const text = (name) => new TextDecoder('utf-8', { fatal: true }).decode(files.get(name))
  const pkg = JSON.parse(text('package.json'))
  const lock = JSON.parse(local('package-lock.json')).packages
  check(pkg.name === 'loft5' && pkg.version === JSON.parse(local('package.json')).version && pkg.private === true &&
    pkg.license === 'UNLICENSED' && pkg.type === 'module', 'Unexpected package metadata')
  check(isDeepStrictEqual(pkg.exports, {
    '.': { types: './dist/index.d.ts', import: './dist/index.js' },
    './pack-loader': './bin/pack-loader.mjs',
    './twin-bridge': './bin/twin-bridge.mjs',
  }), 'Unexpected public exports')
  check(Object.keys(pkg.bin).length === 1 && /^(\.\/)?bin\/loft5\.mjs$/.test(pkg.bin.loft5) &&
    text('bin/loft5.mjs').startsWith('#!/usr/bin/env node\n'), 'Invalid CLI entry')
  for (const script of Object.keys(pkg.scripts ?? {}))
    check(
      !/^(?:pre|post)?(?:install|uninstall|prepare|publish|publishOnly|pack|dependencies|shrinkwrap)$/i.test(script),
      'Unexpected npm lifecycle script',
    )
  check(lock[''].version === pkg.version && isDeepStrictEqual(pkg.dependencies, lock[''].dependencies) &&
    pkg.dependencies['@types/three'] === pkg.dependencies.three, 'Dependency or lockfile mismatch')
  check(lock[''].license === pkg.license && text('dist/player.html').includes(text('LICENSE').trim()), 'Missing project license')
  const notices = text('THIRD_PARTY.md')
  for (const [name, version] of Object.entries(pkg.dependencies)) {
    const entry = lock['node_modules/' + name]
    check(entry?.version === version && !entry.dev &&
      notices.includes('| `' + name + '` | ' + version + ' | ' + entry.license + ' |'), 'Review dependency ' + name)
  }
  const licenses = ['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0']
  for (const [name, entry] of Object.entries(lock))
    if (name && !entry.dev) check(licenses.includes(entry.license), 'Review license of ' + name)
  for (const name of ['three', '@dimforge/rapier3d-compat']) {
    const license = local('node_modules/' + name + '/LICENSE').toString().trim()
    check(license && notices.includes(license) && text('dist/player.html').includes(license), 'Missing license for ' + name)
  }
  const examples = createHash('sha256')
  for (const name of [...files.keys()].sort()) {
    scan(name, text(name))
    check(files.get(name).equals(local(name)), 'Differs from release checkout: ' + name)
    if (name.startsWith('examples/')) examples.update(name + '\0').update(files.get(name))
  }
  // Update only after reviewing the seven synthetic plans and three capture fixtures.
  check(examples.digest('hex') === '9ca9fb1e87a294df4941dfa0c6fbb1f260b4a50674682acc4ecc4a4e86de0c91', 'Review changed example data')
  return {
    ok: true,
    name: pkg.name,
    version: pkg.version,
    files: files.size,
    bytes: archive.length,
    sha256: createHash('sha256').update(archive).digest('hex'),
  }
}

try {
  check(process.argv.length === 3, 'Usage: node tools/release-audit.mjs PATH.tgz')
  const file = process.argv[2]
  const stat = statSync(file)
  check(stat.isFile() && stat.size <= 16 * 1024 ** 2, 'Expected a regular archive up to 16 MiB')
  console.log(JSON.stringify(audit(readFileSync(file))))
} catch (error) {
  console.error('Release audit failed: ' + error.message)
  process.exitCode = 1
}
