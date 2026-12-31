#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { compile, validate } from '../dist/index.js'

const [command, file, arg, ...extra] = process.argv.slice(2)
const usage =
  'loft5 init FILE | validate FILE | inspect FILE [ID] | build FILE OUT.html | preview FILE [PORT]'
const out = (value) => console.log(JSON.stringify(value))
async function run() {
  if (command === '--help' || command === '-h') return console.log(usage)
  if (
    !file ||
    extra.length ||
    !['init', 'validate', 'inspect', 'build', 'preview'].includes(command) ||
    (['init', 'validate'].includes(command) && arg)
  )
    throw Error(usage)
  if (command === 'init') {
    const source = await readFile(new URL('../examples/studio.json', import.meta.url))
    await writeFile(file, source, { flag: 'wx' })
    return out({ ok: true, file })
  }
  const plan = JSON.parse(await readFile(file, 'utf8'))
  const issues = validate(plan)
  if (issues.length) {
    process.exitCode = 1
    return out({ ok: false, issues })
  }
  if (command === 'validate') return out({ ok: true, issues: [] })
  if (command === 'inspect') {
    const { rooms, objects, doors } = plan
    if (arg) {
      const room = rooms.find((r) => r.id === arg)
      if (!room) {
        const item = [...objects, ...doors].find((o) => o.id === arg)
        if (!item) throw Error('Unknown id ' + arg)
        return out(item)
      }
      const [x, z] = room.at,
        [w, d] = room.size
      return out({
        room,
        doors: doors.filter((o) => o.between.includes(arg)).map((o) => o.id),
        objects: objects
          .filter(({ at: [u, v] }) => u >= x && u <= x + w && v >= z && v <= z + d)
          .map((o) => o.id),
      })
    }
    const world = compile(plan)
    return out({
      rooms: rooms.map((r) => r.id),
      doors: doors.length,
      objects: objects.length,
      walls: world.walls.length,
      colliders: world.colliders.length,
    })
  }
  const shell = await readFile(new URL('../dist/player.html', import.meta.url), 'utf8')
  const html = shell.replace('__PLAN_DATA__', () => JSON.stringify(plan).replaceAll('<', '\\u003c'))
  if (command === 'build') {
    if (!arg?.toLowerCase().endsWith('.html')) throw Error(usage)
    await writeFile(arg, html, { flag: 'wx' })
    return out({ ok: true, file: arg, bytes: Buffer.byteLength(html) })
  }
  const port = Number(arg || 0)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error(usage)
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
function fail(err) {
  process.exitCode = 1
  out({ ok: false, error: err.message })
}
run().catch(fail)
