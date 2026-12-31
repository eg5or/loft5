// Optional browser entry. The CLI's encoder and Node APIs stay out of the player.
import {
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  RepeatWrapping,
  NoColorSpace,
  LinearMipmapLinearFilter,
  LinearFilter,
} from 'three'
import { MeshoptDecoder } from 'meshoptimizer/decoder'

const types = { f32: Float32Array, u16: Uint16Array, u32: Uint32Array }
const maxBytes = 256 * 1024 * 1024

function requirePack(condition) {
  if (!condition) throw Error('Invalid LOFT5 asset pack')
}

async function verifiedBytes(entry, data) {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data)
  requirePack(bytes.length > 0 && bytes.length === entry.bytes && bytes.length <= maxBytes)
  if (!globalThis.crypto?.subtle) throw Error('Asset verification requires HTTPS or localhost')
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  if (Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') !== entry.sha256)
    throw Error('Asset checksum mismatch')
  return bytes
}

// The manifest belongs to the app. No external URLs are taken from it by this decoder.
export async function decodeGeometry(manifest, data) {
  requirePack(manifest?.schema === 'loft5.pack/1' && manifest.geometry)
  const { geometry } = manifest
  const bytes = await verifiedBytes(geometry, data)
  const { blocks, shapes, meshes } = geometry
  requirePack([blocks, shapes, meshes].every((a) => Array.isArray(a) && a.length <= 100000))
  await MeshoptDecoder.ready
  let offset = 0,
    decoded = 0
  const arrays = blocks.map(({ type, count, size, mode, length }) => {
    requirePack(Object.hasOwn(types, type) && [1, 2, 3, 4, 16].includes(size))
    const ArrayType = types[type]
    const stride = size * ArrayType.BYTES_PER_ELEMENT
    requirePack(Number.isSafeInteger(count) && count > 0 && (decoded += count * stride) <= maxBytes)
    requirePack(Number.isSafeInteger(length) && length > 0 && offset + length <= bytes.length)
    const source = bytes.subarray(offset, offset + length)
    offset += length
    const array = new ArrayType(count * size)
    const dest = new Uint8Array(array.buffer)
    if (mode === 'raw' && length === dest.length) dest.set(source)
    else if (mode === 'sequence' && size === 1 && type !== 'f32')
      MeshoptDecoder.decodeIndexSequence(dest, count, stride, source)
    else if (mode === 'vertex' && stride % 4 === 0)
      MeshoptDecoder.decodeVertexBuffer(dest, count, stride, source)
    else throw Error('Invalid mesh block')
    return array
  })
  requirePack(offset === bytes.length)
  function attr(id, instance = false) {
    requirePack(Number.isInteger(id) && id >= 0 && id < arrays.length)
    const { size, normalized } = blocks[id]
    const Attribute = instance ? InstancedBufferAttribute : BufferAttribute
    return new Attribute(arrays[id], size, normalized)
  }
  const geometries = shapes.map((shape) => {
    const geo = new BufferGeometry()
    for (const [name, id] of Object.entries(shape.attributes)) {
      requirePack(['position', 'normal', 'uv', 'color', 'tangent', 'uv1'].includes(name))
      geo.setAttribute(name, attr(id))
    }
    const position = geo.getAttribute('position')
    requirePack(
      position?.itemSize === 3 && Object.values(geo.attributes).every((a) => a.count === position.count),
    )
    if (shape.index != null) {
      const index = attr(shape.index)
      requirePack(index.itemSize === 1 && !(index.array instanceof Float32Array))
      geo.setIndex(index)
    }
    for (const group of shape.groups ?? []) geo.addGroup(group.start, group.count, group.materialIndex)
    if (shape.drawRange) geo.setDrawRange(...shape.drawRange)
    return geo
  })
  // Caller supplies the materials, e.g. a neutral one for a lightweight preview.
  // Bake each world matrix into its new root-relative transform; no hierarchy is assumed.
  function createMesh(i, material) {
    const info = meshes[i]
    requirePack(
      info && geometries[info.shape] && info.matrix.length === 16 && info.matrix.every(Number.isFinite),
    )
    const geo = geometries[info.shape]
    let mesh
    if (info.instances != null) {
      const matrix = attr(info.instances, true)
      requirePack(matrix.itemSize === 16 && matrix.count >= info.count && info.count >= 0)
      mesh = new InstancedMesh(geo, material, 0)
      mesh.instanceMatrix = matrix
      mesh.count = info.count
      if (info.colors != null) mesh.instanceColor = attr(info.colors, true)
    } else mesh = new Mesh(geo, material)
    mesh.matrixAutoUpdate = false
    mesh.matrix.fromArray(info.matrix)
    mesh.matrixWorldNeedsUpdate = true
    mesh.visible = info.visible ?? true
    return mesh
  }
  return { geometries, arrays, createMesh }
}

export async function createFinishDecoder(renderer, transcoderPath = '') {
  const { KTX2Loader } = await import('three/addons/loaders/KTX2Loader.js')
  const loader = new KTX2Loader().setTranscoderPath(transcoderPath).setWorkerLimit(1).detectSupport(renderer)
  return {
    async decode(entry, data) {
      const bytes = await verifiedBytes(entry, data)
      const texture = await new Promise((resolve, reject) =>
        loader.parse(Uint8Array.from(bytes).buffer, resolve, reject),
      )
      if (
        texture.image.width !== entry.size ||
        texture.image.height !== entry.size ||
        texture.mipmaps.length !== entry.levels
      ) {
        texture.dispose()
        throw Error('Invalid finish dimensions')
      }
      texture.name = 'loft5/finish/' + entry.kind
      texture.colorSpace = NoColorSpace
      texture.wrapS = texture.wrapT = RepeatWrapping
      texture.magFilter = LinearFilter
      texture.minFilter = LinearMipmapLinearFilter
      texture.anisotropy = 2
      texture.needsUpdate = true
      return texture
    },
    dispose: () => loader.dispose(),
  }
}
