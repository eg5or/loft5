import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { MeshoptEncoder } from 'meshoptimizer/encoder'
import { decodeGeometry } from './pack-loader.mjs'

const types = new Map([
  [Float32Array, 'f32'],
  [Uint16Array, 'u16'],
  [Uint32Array, 'u32'],
])
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Lossless only. Do not reorder triangle corners or quantize the player's assets. */
export async function packGeometry(scene) {
  await MeshoptEncoder.ready
  const shapeIds = new Map(),
    blockIds = new Map(),
    blocks = [],
    shapes = [],
    meshes = []
  const raw = [],
    unique = [],
    encoded = []
  function block(attr, index = false) {
    const { array, itemSize: size, count, normalized } = attr
    const type = types.get(array.constructor)
    if (!type || !count || attr.isInterleavedBufferAttribute || size * count !== array.length)
      throw Error('Unsupported or empty attribute')
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    raw.push(bytes)
    const key = [type, size, normalized, index, sha256(bytes)].join('/')
    if (blockIds.has(key)) return blockIds.get(key)
    const id = blocks.length
    blockIds.set(key, id)
    unique.push(bytes)
    const stride = size * array.BYTES_PER_ELEMENT
    let mode = 'raw',
      packed = bytes
    if (index) {
      mode = 'sequence'
      packed = MeshoptEncoder.encodeIndexSequence(bytes, count, stride)
    } else if (stride % 4 === 0) {
      mode = 'vertex'
      packed = MeshoptEncoder.encodeVertexBuffer(bytes, count, stride)
    }
    if (packed.length >= bytes.length) {
      mode = 'raw'
      packed = bytes
    }
    blocks.push({ type, count, size, normalized, mode, length: packed.length })
    encoded.push(packed)
    return id
  }
  function shapeId(geo) {
    if (shapeIds.has(geo)) return shapeIds.get(geo)
    if (Object.keys(geo.morphAttributes).length) throw Error('Morph targets require a separate dynamic asset')
    const shape = { attributes: {} }
    for (const [name, attr] of Object.entries(geo.attributes)) shape.attributes[name] = block(attr)
    if (geo.index) shape.index = block(geo.index, true)
    if (geo.groups.length) shape.groups = geo.groups
    if (Number.isFinite(geo.drawRange.count)) shape.drawRange = [geo.drawRange.start, geo.drawRange.count]
    const id = shapes.length
    shapeIds.set(geo, id)
    shapes.push(shape)
    return id
  }
  scene.updateMatrixWorld(true)
  function visit(node, visible = true) {
    visible &&= node.visible
    if (node.isSkinnedMesh) throw Error('Skinned meshes must stay dynamic')
    if (node.isMesh) {
      const row = { shape: shapeId(node.geometry), matrix: node.matrixWorld.toArray() }
      if (!visible) row.visible = false
      if (node.isInstancedMesh) {
        row.count = node.count
        row.instances = block(node.instanceMatrix)
        if (node.instanceColor) row.colors = block(node.instanceColor)
      }
      meshes.push(row)
    }
    for (const child of node.children) visit(child, visible)
  }
  visit(scene)
  const buffer = Buffer.concat(encoded)
  const geometry = {
    file: 'geometry.bin',
    bytes: buffer.length,
    sha256: sha256(buffer),
    blocks,
    shapes,
    meshes,
  }
  const start = performance.now()
  const decoded = await decodeGeometry({ schema: 'loft5.pack/1', geometry }, buffer)
  const decodeMs = Math.round(performance.now() - start)
  for (const [i, array] of decoded.arrays.entries()) {
    if (!unique[i].equals(Buffer.from(array.buffer))) throw Error('Non-identical Meshopt round trip')
  }
  for (const geo of decoded.geometries) geo.dispose()
  const rawData = Buffer.concat(raw),
    uniqueData = Buffer.concat(unique)
  const stats = {
    meshes: meshes.length,
    shapes: shapes.length,
    instanced: meshes.filter((m) => m.instances != null).length,
    attributes: raw.length,
    uniqueBlocks: unique.length,
    rawBlocks: blocks.filter((b) => b.mode === 'raw').length,
    rawBytes: rawData.length,
    uniqueBytes: uniqueData.length,
    meshoptBytes: buffer.length,
    rawGzipBytes: gzipSync(rawData).length,
    uniqueGzipBytes: gzipSync(uniqueData).length,
    meshoptGzipBytes: gzipSync(buffer).length,
    exact: true,
    decodeMs,
  }
  return { buffer, geometry, stats }
}
