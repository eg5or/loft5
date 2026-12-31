import type { Scene, PerspectiveCamera, WebGLRenderer } from 'three'

/** Metres, +X east, +Z south. Yaw in degrees measured clockwise from north (-Z). */
export type XZ = [number, number]
export interface Room {
  /** Optional absolute vertices. Omit closing vertex. The at/size rectangle encloses them. */
  outline?: XZ[]
  id: string
  /** North-west (minimum X, minimum Z) corner of the floor. */
  at: XZ
  size: XZ
  wall?: string
  floor?: string
  floorType?: 'wood' | 'concrete' | 'tile'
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
  /** Top of a supporting deck, metres above the room floor. */
  base?: number
  asset?: string
  material?: string
  wear?: number
  pillows?: number
  blanket?: boolean
  id: string
  type: 'table' | 'sofa' | 'lamp' | 'box' | 'shelf' | 'stairs' | 'cabinet'
  /** Floor centre, world coordinates. */
  at: XZ
  /** Width, height, depth before rotation. */
  size: [number, number, number]
  /** Clockwise quarter turns in degrees. Front is +Z at 0. */
  yaw?: 0 | 90 | 180 | 270
  color?: string
  on?: boolean
  climbable?: boolean
  /** Twin banisters on stair flights. */
  railings?: boolean
}
export interface WindowPlan {
  id: string
  room: string
  side: 'north' | 'south' | 'east' | 'west'
  offset: number
  width: number
  sill: number
  height: number
}
export interface Prop {
  components?: Record<string, unknown>
  material?: string
  id: string
  kind: 'bottle' | 'book' | 'mug' | 'camera' | 'crate' | 'box'
  size: [number, number, number]
  at: XZ
  /** Height of the bottom face above floor. */
  y?: number
  color?: string
  mass?: number
  friction?: number
  bounce?: number
}
export interface Plan {
  architecture?: import('./architecture.js').Architecture
  style?: string
  clutter?: number
  seed?: number
  id?: string
  windows?: WindowPlan[]
  props?: Prop[]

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
  action: 'open' | 'close' | 'on' | 'off' | 'sit' | 'stand' | 'take' | 'place' | 'inspect' | 'carry'
}
export type Quality = 'low' | 'medium' | 'high'
export interface Settings {
  /** Optional 4K limit on fine-pointer desktops in High quality. */
  resolution?: 'balanced' | 'native'
  quality?: Quality | 'auto'
  weather?: 'clear' | 'rain' | 'snow'
  hour?: number
  muted?: boolean
  exposure?: boolean
  bloom?: boolean
  volume?: boolean
  reflections?: boolean
  pbr?: boolean
  indirect?: boolean
  contacts?: boolean
}
export interface MountOptions extends Settings {
  /** Disable to compare identical camera paths without door occlusion. */
  portals?: boolean
  /** Optional byte-exact finish palette shared by multiple viewers. */
  finishPack?: import('./pack-finishes.js').FinishPack
  plugins?: import('./devices.js').DevicePlugin[]
  storageKey?: string | false
  onMessage?: (message: string) => void
  controls?: boolean
  onTarget?: (target: Target | null) => void
  onUse?: (target: Target) => void
}
export interface Runtime {
  canTravel?(): boolean
  world: import('./world.js').World
  configure(settings: Settings): void
  stats(): {
    fps: number
    quality: string
    calls: number
    triangles: number
    textures: number
    geometries: number
    hidden: number
    width: number
    height: number
  }
  poseAt(x: number, z: number, yaw: number, pitch: number): boolean
  action(name: string): boolean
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
