import { detailTexture, finishMap, finishes, type Finish } from './effects-bake.js'

/** One verified palette. Pixel buffers are private and independent of WebGL contexts. */
export interface FinishPack {
  readonly maps: number
  readonly bytes: number
}

const packs = new WeakMap<FinishPack, Map<string, Uint8Array>>()
const maxBytes = 3 * 1024 * 1024
const invalid = () => Error('Invalid LOFT5 finish pack')

/** L5F/1 is one header line, unmodified RGBA tiles and a binary SHA-256 trailer.
 * Only fixed-size known tiles can be requested. Nothing in a pack is a URL. */
export async function decodeFinishes(source: ArrayBuffer | Uint8Array): Promise<FinishPack> {
  if (source.byteLength <= 32 || source.byteLength > maxBytes) throw invalid()
  // Own the bytes before the async step, including when given a Node Buffer view.
  const data = Uint8Array.from(source instanceof Uint8Array ? source : new Uint8Array(source))
  return verify(data)
}

async function verify(data: Uint8Array<ArrayBuffer>): Promise<FinishPack> {
  if (data.length <= 32) throw invalid()
  if (!globalThis.crypto?.subtle) throw Error('Finish verification requires HTTPS or localhost')
  const payload = data.subarray(0, -32)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', payload))
  if (!digest.every((b, i) => b === data[payload.length + i])) throw Error('Finish checksum mismatch')
  const end = payload.subarray(0, 2048).indexOf(10)
  if (end < 0) throw invalid()
  const header = JSON.parse(new TextDecoder().decode(payload.subarray(0, end)))
  if (
    header?.schema !== 'loft5.finish/1' ||
    !Array.isArray(header.maps) ||
    !header.maps.length ||
    header.maps.length > Object.keys(finishes).length
  )
    throw invalid()
  const tiles = new Map<string, Uint8Array>()
  let offset = end + 1
  for (const entry of header.maps) {
    const { kind, size } = entry ?? {}
    if (
      typeof kind !== 'string' ||
      !Object.hasOwn(finishes, kind) ||
      !(kind === 'floor' ? [252, 360] : [128, 192]).includes(size)
    )
      throw invalid()
    const next = offset + size * size * 4
    if (next > payload.length || tiles.has(kind)) throw invalid()
    tiles.set(kind, payload.subarray(offset, next))
    offset = next
  }
  if (offset !== payload.length) throw invalid()
  const pack = Object.freeze({ maps: tiles.size, bytes: data.byteLength })
  packs.set(pack, tiles)
  return pack
}

/** Fetch one optional lossless palette alongside the plan. Failures never prevent a walk. */
export async function preloadFinishes(
  base: string | URL,
  options: { signal?: AbortSignal; timeoutMs?: number; onError?: (error: unknown) => void } = {},
): Promise<FinishPack | undefined> {
  const request = new AbortController()
  const cancel = () => request.abort()
  const timeout = setTimeout(cancel, options.timeoutMs ?? 1500)
  options.signal?.addEventListener('abort', cancel, { once: true })
  try {
    if (options.signal?.aborted) return
    const directory = new URL(base, globalThis.location?.href)
    if (!directory.pathname.endsWith('/')) directory.pathname += '/'
    const response = await fetch(new URL('finishes.l5f', directory), {
      mode: 'same-origin',
      redirect: 'error',
      signal: request.signal,
    })
    if (!response.ok || !response.body) throw Error('Finish request failed: ' + response.status)
    if (Number(response.headers.get('content-length')) > maxBytes) throw invalid()
    // Limit the decoded stream too, even with chunked transfer or HTTP compression.
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if ((size += value.length) > maxBytes) throw invalid()
      chunks.push(value)
    }
    const data = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      data.set(chunk, offset)
      offset += chunk.length
    }
    const pack = await verify(data)
    if (!request.signal.aborted) return pack
  } catch (error) {
    request.abort()
    if (!options.signal?.aborted) options.onError?.(error)
  } finally {
    clearTimeout(timeout)
    options.signal?.removeEventListener('abort', cancel)
  }
}

// Share only deterministic CPU data between editor previews. Texture ownership stays
// with each zone cache, so changing a scene or closing one viewer cannot alter another.
const generated = new Map<string, Uint8Array>()
let used = 0
export function finishTile(kind: Finish, n: number, pack?: FinishPack) {
  const packed = pack && packs.get(pack)?.get(kind)
  if (packed?.length === n * n * 4) {
    const texture = detailTexture(kind, n, packed.slice())
    texture.userData.source = 'pack'
    return texture
  }
  const key = kind + '/' + n
  const pixels = generated.get(key)
  if (pixels) {
    generated.delete(key)
    generated.set(key, pixels)
    return detailTexture(kind, n, pixels.slice())
  }
  const texture = finishMap(kind, n)
  const bytes = texture.image.data as Uint8Array
  if (bytes.length > maxBytes) return texture
  while (used + bytes.length > maxBytes) {
    const oldest = generated.keys().next().value!
    used -= generated.get(oldest)!.length
    generated.delete(oldest)
  }
  generated.set(key, bytes.slice())
  used += bytes.length
  return texture
}
