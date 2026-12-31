import type { Scene, PerspectiveCamera, WebGLRenderer } from 'three'

/** Metres, +X east, +Z south. Yaw in degrees measured clockwise from north (-Z). */
export type XZ = [number, number]
export interface Room {
  id: string
  /** North-west (minimum X, minimum Z) corner of the floor. */
  at: XZ
  size: XZ
  wall?: string
  floor?: string
}
export interface Door {
  id: string
  /** Two adjacent rooms sharing an edge. */
  between: [string, string]
  /** Centre of the opening on that edge. */
  at: XZ
  width: number
  open?: boolean
}
export interface Furniture {
  id: string
  type: 'table' | 'sofa' | 'lamp' | 'box' | 'shelf'
  /** Floor centre, world coordinates. */
  at: XZ
  /** Width, height, depth before rotation. */
  size: [number, number, number]
  /** Clockwise quarter turns in degrees. Front is +Z at 0. */
  yaw?: 0 | 90 | 180 | 270
  color?: string
  on?: boolean
}
export interface Plan {
  version: 1
  units: 'm'
  height: number
  spawn: { at: XZ; yaw: number; pitch?: number }
  rooms: Room[]
  doors: Door[]
  objects: Furniture[]
}
export interface Issue {
  path: string
  message: string
}
export interface Target {
  id: string
  action: 'open' | 'close' | 'on' | 'off'
}
export interface MountOptions {
  controls?: boolean
  onTarget?: (target: Target | null) => void
  onUse?: (target: Target) => void
}
export interface Runtime {
  scene: Scene
  camera: PerspectiveCamera
  renderer: WebGLRenderer
  /** Walking speeds in metres per second until the next call. */
  move(forward: number, right: number): void
  /** Delta in degrees; positive looks right/up. */
  look(right: number, up: number): void
  use(): boolean
  dispose(): void
}
