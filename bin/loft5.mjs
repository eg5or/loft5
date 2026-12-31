#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { checked, importPlan, inspect, optimize, project } from './project.mjs'

const [command, ...args] = process.argv.slice(2)
const [file, arg, more] = args
const commands = {
  pack: 'PLAN.json NEW_DIR [low|medium|high] [--finishes-only]',
  capture: '--help',
  create: 'OUT.json [TEMPLATE]',
  assets: '[GROUP]',
  library: 'MANIFEST.json',
  audit: 'FILE',
  compose: 'BRIEF.json OUT.json',
  furnish: 'FILE OUT.json ROOM PRESET',
  catalog: '[GROUP]',
  init: 'OUT.json',
  import: 'SOURCE OUT.json',
  validate: 'FILE',
  inspect: 'FILE [ID]',
  edit: 'FILE ID PATCH_JSON',
  optimize: 'FILE OUT.json',
  build: 'FILE OUT.html',
  preview: 'FILE [PORT]',
  walk: 'FILE [BASELINE.json]',
  diagnose: 'FILE NEW_DIR [BASELINE.json]',
  mcp: 'FILE',
}
const out = (value) => console.log(JSON.stringify(value))
const read = (path) => readFile(path, 'utf8')
async function save(file, content, extension, extra = {}) {
  if (!file.toLowerCase().endsWith(extension)) throw Error('Expected an output ending in ' + extension)
  await writeFile(file, content, { flag: 'wx', mode: 0o600 })
  return out({ ok: true, file, bytes: Buffer.byteLength(content), ...extra })
}

async function run() {
  if (command === 'pack') return (await import('./pack.mjs')).pack(args)
  if (command === 'capture') return (await import('./capture.mjs')).capture(args)
  if (command === '--help' || command === '-h') return out({ commands })
  if (command === 'assets') return out((await import('../dist/assets.js')).inventory(file))
  if (command === 'catalog') {
    const { catalog, materials } = await import('../dist/index.js')
    if (file === 'props') return out((await import('../dist/edit-props.js')).propSpecs)
    if (file === 'presets') return out((await import('../dist/furnish.js')).roomPresets)
    const rows =
      file === 'materials' ? materials : catalog.filter((i) => !file || i.asset.startsWith(file + '.'))
    return out(rows)
  }
  const usage = Object.hasOwn(commands, command) && commands[command].split(' ')
  if (
    !file ||
    !usage ||
    args.length > usage.length ||
    args.length < usage.filter((s) => !s.startsWith('[')).length
  )
    throw Error('Usage: loft5 --help')
  if (command === 'library') return out(await (await import('./library.mjs')).privateLibrary(file))
  if (command === 'init' || command === 'create') {
    const template = arg ?? 'studio'
    if (
      !['residence', 'atelier', 'studio', 'apartment', 'courtyard', 'reading', 'architecture'].includes(
        template,
      )
    )
      throw Error('Unknown template')
    const plan = JSON.parse(await read(new URL('../examples/' + template + '.json', import.meta.url)))
    plan.id = 'space-' + randomUUID()
    return save(file, JSON.stringify(plan, null, 2) + '\n', '.json')
  }
  if (command === 'mcp') return (await import('./mcp.mjs')).serve(project(file))
  if (command === 'edit') {
    const target = project(file)
    return out(target.edit(arg, JSON.parse(more), target.read(false).revision))
  }
  const source = await read(file)
  if (command === 'compose') {
    const { compose } = await import('../dist/brief.js')
    const { plan, ...info } = compose({ ...JSON.parse(source), id: 'space-' + randomUUID() })
    return save(arg, JSON.stringify(checked(plan), null, 2) + '\n', '.json', info)
  }
  if (command === 'import') return save(arg, JSON.stringify(importPlan(source), null, 2) + '\n', '.json')
  if (command === 'audit') {
    const { audit } = await import('../dist/assets.js')
    const data = JSON.parse(source),
      report = audit(data)
    if (report.ok) {
      const route = await (await import('./walk.mjs')).walk(data)
      report.ok = route.ok
      report.route = { steps: route.steps, interactions: route.interactions.length, issues: route.issues }
    }
    if (!report.ok) process.exitCode = 1
    return out(report)
  }
  const plan = checked(JSON.parse(source))
  if (command === 'validate') return out({ ok: true, issues: [] })
  if (command === 'furnish') {
    const { furnish } = await import('../dist/furnish.js')
    const { plan: next, objects, props, skipped } = furnish(plan, more, args[3])
    return save(arg, JSON.stringify(next, null, 2) + '\n', '.json', { objects, props, skipped })
  }
  if (command === 'inspect') return out(inspect(plan, arg))
  if (command === 'optimize')
    return save(arg, JSON.stringify(optimize(plan)), '.json', { inputBytes: Buffer.byteLength(source) })
  if (command === 'walk' || command === 'diagnose') {
    const { walk } = await import('./walk.mjs')
    const baseline = command === 'walk' ? arg : more
    const route = await walk(plan, baseline ? JSON.parse(await read(baseline)) : undefined)
    const report = command === 'walk' ? route : await diagnose(plan, route, arg)
    if (!report.ok) process.exitCode = 1
    return out(report)
  }

  const shell = await read(new URL('../dist/player.html', import.meta.url))
  const html = shell.replace('__PLAN_DATA__', () => JSON.stringify(plan).replaceAll('<', '\\u003c'))
  if (command === 'build') return save(arg, html, '.html')
  const port = Number(arg || 0)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid port')
  const server = createServer((req, res) => {
    if (
      req.url !== '/' ||
      req.method !== 'GET' ||
      req.headers.host !== '127.0.0.1:' + server.address().port
    ) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html)
  })
  server.on('error', fail)
  server.listen(port, '127.0.0.1', () => out({ url: 'http://127.0.0.1:' + server.address().port + '/' }))
}

async function diagnose(plan, route, dir) {
  const { diagnoseScene } = await import('./browser.mjs')
  await mkdir(dir, { mode: 0o700 })
  const stats = await diagnoseScene(plan, route, dir)
  const report = { ok: route.ok && stats.background.ok, walk: route, ...stats }
  await writeFile(join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  })
  return report
}

function fail(err) {
  process.exitCode = 1
  const error = err.issues ? { issues: err.issues } : { error: err.message }
  if (command === 'mcp') console.error('Cannot open a valid LOFT5 project for stdio.')
  else out({ ok: false, ...error })
}
run().catch(fail)
