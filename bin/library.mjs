import { realpath, readFile, stat } from 'node:fs/promises'
import { dirname, relative, isAbsolute, resolve, extname, sep } from 'node:path'
import { inventory } from '../dist/assets.js'
/** A local manifest can only describe files under its own root. Never embed them in a plan. */
export async function privateLibrary(file) {
  const actual = await realpath(file),
    root = dirname(actual)
  if ((await stat(actual)).size > 1024 * 1024) throw Error('Manifest too large')
  const data = JSON.parse(await readFile(actual, 'utf8'))
  if (data?.version !== 1 || !Array.isArray(data.assets) || data.assets.length > 1000)
    throw Error('Expected a v1 asset manifest')
  const ids = new Set(),
    out = []
  for (const item of data.assets) {
    if (
      typeof item?.id !== 'string' ||
      !/^local\.[a-z0-9_-]{1,60}$/.test(item.id) ||
      ids.has(item.id) ||
      !inventory(item.proxy).some((s) => s.asset === item.proxy)
    )
      throw Error('Check id and proxy')
    ids.add(item.id)
    if (
      !Array.isArray(item.size) ||
      item.size.length !== 3 ||
      !item.size.every((v) => Number.isFinite(v) && v > 0 && v <= 100) ||
      ![item.source, item.license].every((s) => typeof s === 'string' && s.trim())
    )
      throw Error('Expected measurements and source rights')
    let bytes = 0
    for (const [key, ext] of [
      ['model', ['.glb']],
      ['preview', ['.png', '.webp', '.jpg']],
      ['low', ['.glb']],
      ['sound', ['.wav', '.ogg']],
    ]) {
      if (key !== 'model' && item[key] == null) continue
      const value = item[key]
      if (
        typeof value !== 'string' ||
        isAbsolute(value) ||
        value.split(/[\\/]/).includes('..') ||
        !ext.includes(extname(value).toLowerCase())
      )
        throw Error('Local asset path expected')
      const f = await realpath(resolve(root, value)),
        p = relative(root, f)
      if (isAbsolute(p) || p === '..' || p.startsWith('..' + sep)) throw Error('File outside asset library')
      const info = await stat(f)
      if (!info.isFile() || !info.size) throw Error('Empty asset')
      bytes += info.size
    }
    out.push({
      id: item.id,
      proxy: item.proxy,
      size: item.size,
      license: item.license,
      bytes,
      scope: 'local',
      export: false,
    })
  }
  return out
}
