// Serve only named, self-contained milestone builds. Never expose the source tree or local plans.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
const root = process.argv[2] || 'local/builds'
const port = Number(process.argv[3] || 4855)
createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  const path = req.url.split('?')[0]
  if (
    req.headers.host !== '127.0.0.1:' + port ||
    !['HEAD', 'GET'].includes(req.method) ||
    !/^\/(?:v0\.[5-9](?:-layout)?|v1\.0|architecture|twin|studio|latest)?$/.test(path)
  ) {
    res.writeHead(404).end()
    return
  }
  try {
    const b = await readFile(join(root, (path.slice(1) || 'latest') + '.html'))
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': b.length })
    res.end(req.method === 'HEAD' ? undefined : b)
  } catch {
    res.writeHead(404).end()
  }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'))
