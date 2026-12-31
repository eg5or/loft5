// Release acceptance. Install only a byte-verified package into a new, empty project.
import { mkdtemp, writeFile, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'

const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const archive = resolve(process.argv[2] ?? 'loft5-' + version + '.tgz')
const tool = (file) => fileURLToPath(new URL(file, import.meta.url))
const run = (exe, args, cwd) =>
  execFileSync(exe, args, { cwd, encoding: 'utf8', timeout: 120000, env: { ...process.env, NODE_PATH: '' } })
console.log(run(process.execPath, [tool('./release-audit.mjs'), archive]))
const dir = await mkdtemp(join(tmpdir(), 'loft5-check-'))
const cli = join(dir, 'node_modules/.bin/loft5')
const command = (...args) => {
  const text = run(cli, args, dir)
  const result = JSON.parse(text)
  assert.notEqual(result.ok, false, text)
  return result
}
const read = (path) => readFile(join(dir, path), 'utf8')
async function preview(file) {
  const p = spawn(cli, ['preview', file, '0'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] })
  const rl = createInterface({ input: p.stdout })
  const finished = once(p, 'exit')
  const timeout = AbortSignal.timeout(10000)
  try {
    const [line] = await Promise.race([
      once(rl, 'line', { signal: timeout }),
      finished.then(() => {
        throw Error('preview exited')
      }),
    ])
    const { url } = JSON.parse(line)
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/)
    const res = await fetch(url, { signal: timeout })
    assert.equal(res.status, 200)
    assert.equal(await res.text(), await read('tour.html'))
    assert.equal((await fetch(url + 'package.json', { signal: timeout })).status, 404)
  } finally {
    rl.close()
    if (p.exitCode === null) p.kill()
    await Promise.race([finished, sleep(3000, undefined, { ref: false })])
  }
}
try {
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify({ name: 'second-project', private: true, type: 'module' }),
  )
  run('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', archive], dir)
  assert.ok((await realpath(cli)).startsWith((await realpath(dir)) + '/node_modules/loft5/'))
  const sample = 'node_modules/loft5/examples/capture/'
  command('create', 'sample.json', 'residence')
  command('compose', sample + 'brief-80.json', 'brief.json')
  const concept = command('audit', 'brief.json')
  const trace = command('capture', 'plan', sample + 'rooms.svg', 'survey', sample + 'calibration.json')
  assert.deepEqual([trace.rooms, trace.doors, trace.windows], [3, 2, 2])
  command('import', trace.plan, 'restored.json')
  const fitted = command('furnish', 'restored.json', 'office.json', 'hall', 'office')
  assert.equal(fitted.skipped.length, 0)
  command('edit', 'office.json', 'window-lamp', '{"on":false}')
  command('validate', 'office.json')
  const audit = command('audit', 'office.json')
  assert.ok(audit.route.interactions > 0)
  const optimized = command('optimize', 'office.json', 'final.json')
  assert.ok(optimized.bytes < optimized.inputBytes)
  assert.deepEqual(command('walk', 'office.json'), command('walk', 'final.json'))
  command('build', 'final.json', 'tour.html')
  command('import', 'tour.html', 'roundtrip.json')
  assert.deepEqual(JSON.parse(await read('roundtrip.json')), JSON.parse(await read('final.json')))
  await preview('final.json')
  await writeFile(
    join(dir, 'main.mts'),
    [
      'import { readPlan, validate, compile, DigitalTwin, Building, readUtilities, type Plan } from "loft5"',
      'const plan:Plan = readPlan("{}")',
      'const world = compile(plan)',
      'void [world,validate(plan),DigitalTwin,Building,readUtilities]',
    ].join('\n'),
  )
  run(
    process.execPath,
    [
      tool('../node_modules/typescript/bin/tsc'),
      '--strict',
      '--target',
      'ES2022',
      '--module',
      'NodeNext',
      '--noEmit',
      'main.mts',
    ],
    dir,
  )
  run(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      [
        "import {compile,readPlan} from 'loft5'",
        "import {readFileSync} from 'node:fs'",
        "import {createTwinBridge} from 'loft5/twin-bridge'",
        "import {decodeGeometry} from 'loft5/pack-loader'",
        "const world=compile(readPlan(readFileSync('final.json','utf8')))",
        "if(world.lamps.get('window-lamp')!==false || !createTwinBridge || !decodeGeometry) throw Error('API')",
      ].join('\n'),
    ],
    dir,
  )
  console.log(
    JSON.stringify({
      ok: true,
      concept: concept.route,
      calibrated: audit.route,
      optimized,
      preview: true,
      types: true,
      roundtrip: true,
    }),
  )
} finally {
  // Only dispose of our own fresh test project.
  await rm(dir, { recursive: true, force: true })
}
