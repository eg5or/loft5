import { checked } from './project.mjs'
import { assemble as build } from './capture-core.mjs'

export { round, traceRaster, calibrate, dxf, lidar } from './capture-core.mjs'

export function assemble(data, cfg = {}) {
  return build(data, cfg, checked)
}
