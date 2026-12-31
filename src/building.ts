import type { MountOptions, Plan, Runtime, XZ } from './types.js'
import { mount } from './runtime.js'
import { compile, type World } from './world.js'
import { blocked } from './layout.js'
import { propBox } from './furniture.js'

export interface BuildingEntry {
  at: XZ
  yaw: number
  pitch?: number
  /** Optional landing height within this floor, e.g. a mezzanine. */
  y?: number
}
export interface BuildingExit {
  id: string
  kind: 'lift' | 'stairs'
  at: XZ
  y?: number
  /** Activation distance in metres. Defaults to 1.2. */
  radius?: number
  to: { floor: string; entry: string }
}
export interface BuildingFloor {
  id: string
  /** Loaders are trusted host code. JSON never selects a URL or imports a script. */
  plan: Plan | ((signal: AbortSignal) => Plan | Promise<Plan>)
  entries: Record<string, BuildingEntry>
  exits: BuildingExit[]
}
export interface BuildingPlan {
  id: string
  floors: BuildingFloor[]
}
export interface BuildingOptions extends MountOptions {
  canLeave?: (runtime: Runtime) => boolean
  mountFloor?: typeof mount
  onChange?: (runtime: Runtime, floor: string) => void
}
export type BuildingReason =
  | 'disposed'
  | 'cancelled'
  | 'loading'
  | 'busy'
  | 'unreachable'
  | 'destination'
  | 'load'
  | 'mount'
  | 'started'
  | 'missing'
  | 'ok'

const idOk = (s: string) => typeof s === 'string' && !!s.trim() && s.length <= 120
const pointOk = (p: XZ, y = 0) =>
  Array.isArray(p) &&
  p.length === 2 &&
  Number.isFinite(p[0]) &&
  Number.isFinite(p[1]) &&
  Number.isFinite(y) &&
  y >= 0
const refuse = () => {
  throw new Error('Invalid building graph')
}

function graph(plan: BuildingPlan) {
  if (!idOk(plan.id) || !Array.isArray(plan.floors) || !plan.floors.length) refuse()
  const floors = new Map<string, BuildingFloor>()
  for (const f of plan.floors) {
    if (
      !idOk(f.id) ||
      floors.has(f.id) ||
      !f.plan ||
      !f.entries ||
      !Object.keys(f.entries).length ||
      !Array.isArray(f.exits)
    )
      refuse()
    for (const [name, p] of Object.entries(f.entries)) {
      if (
        !idOk(name) ||
        !pointOk(p.at, p.y) ||
        !Number.isFinite(p.yaw) ||
        (p.pitch !== undefined && (!Number.isFinite(p.pitch) || Math.abs(p.pitch) > 85))
      )
        refuse()
    }
    const ids = new Set<string>()
    for (const x of f.exits) {
      if (
        !idOk(x.id) ||
        ids.has(x.id) ||
        !['lift', 'stairs'].includes(x.kind) ||
        !pointOk(x.at, x.y) ||
        !idOk(x.to?.floor) ||
        !idOk(x.to?.entry) ||
        (x.radius !== undefined && (!Number.isFinite(x.radius) || x.radius <= 0 || x.radius > 3))
      )
        refuse()
      ids.add(x.id)
    }
    floors.set(f.id, {
      id: f.id,
      entries: structuredClone(f.entries),
      exits: structuredClone(f.exits),
      plan: typeof f.plan === 'function' ? f.plan : structuredClone(f.plan),
    })
  }
  for (const f of floors.values())
    for (const x of f.exits) {
      const target = floors.get(x.to.floor)
      if (!target || target === f || !Object.hasOwn(target.entries, x.to.entry)) refuse()
    }
  return floors
}

function free(w: World, x: number, z: number, y: number) {
  if (y + 1.78 > w.plan.height || !w.clear(x, z, undefined, y)) return false
  for (const p of w.props) {
    if (p.broken) continue
    const box = propBox(p)
    if (p.y + box.height / 2 > y && p.y - box.height / 2 < y + 1.78 && blocked(x, z, box)) return false
  }
  return true
}

function landing(w: World, anchor: { at: XZ; y?: number }) {
  const {
    at: [x, z],
    y = 0,
  } = anchor
  return Math.abs(w.floorAt(x, z, y) - y) < 0.005 && free(w, x, z, y)
}

function reachable(w: World, exit: BuildingExit) {
  const { x, z } = w.position
  const dx = exit.at[0] - x,
    dz = exit.at[1] - z
  const distance = Math.hypot(dx, dz)
  if (!Number.isFinite(distance) || distance > (exit.radius ?? 1.2)) return false
  // Follow the entire approach, not the distance through a closed wall.
  const steps = Math.max(1, Math.ceil(distance / 0.05))
  let y = w.player.y
  for (let i = 0; i <= steps; i++) {
    const px = x + (dx * i) / steps,
      pz = z + (dz * i) / steps
    const h = w.floorAt(px, pz, y)
    if (Math.abs(h - y) > 0.205 || !free(w, px, pz, h)) return false
    y = h
  }
  return Math.abs(y - (exit.y ?? 0)) < 0.005
}

function idle(app: Runtime) {
  const w = app.world,
    p = w.player
  if (
    p.held ||
    p.seat ||
    !p.grounded ||
    Math.abs(p.vy) > 0.001 ||
    p.crouch > 0.01 ||
    app.canTravel?.() === false
  )
    return false
  if (w.props.some((o) => o.moving) || w.structure.lifts.some((l) => l.duration > 0)) return false
  if (w.doors.some((d) => d.progress !== +d.open) || w.drawers.some((d) => d.progress !== +d.open)) return false
  for (const s of w.devices.stations.values()) if (s.kind === 'fridge' && s.progress !== +s.active) return false
  return true
}

/** Restore the previous canvas if the renderer threw after appending a new one. */
function discardCanvases(stage: HTMLElement, keep: Set<Element>) {
  for (const node of Array.from(stage.children ?? [])) {
    if (keep.has(node) || node.tagName !== 'CANVAS') continue
    try {
      ;(node as HTMLCanvasElement).getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
    } catch {
      /* Context may already have been lost. */
    } finally {
      node.remove()
    }
  }
}

/** One active floor. Commit is synchronous, after lazy loading, graph and clearance checks. */
export class Building {
  readonly #stage: HTMLElement
  readonly #floors: Map<string, BuildingFloor>
  readonly #buildingId: string
  readonly #options: BuildingOptions
  #current?: { floor: BuildingFloor; app: Runtime; ready: () => boolean }
  #reason: BuildingReason = 'ok'
  #job?: AbortController
  #disposed = false
  constructor(stage: HTMLElement, plan: BuildingPlan, options: BuildingOptions = {}) {
    this.#stage = stage
    this.#floors = graph(plan)
    this.#buildingId = plan.id
    this.#options = { ...options }
  }
  get floor() {
    return this.#current?.floor.id
  }
  get app() {
    return this.#current?.app
  }
  get loading() {
    return !!this.#job
  }
  get reason() {
    return this.#reason
  }
  #fail(reason: BuildingReason) {
    this.#reason = reason
    return false
  }
  #retire(app?: Runtime) {
    if (!app) return
    try {
      app.dispose()
    } catch {
      // A third-party disposal hook must not undo an already committed transfer.
      try {
        app.renderer?.dispose()
      } catch {
        /* unavailable */
      }
      try {
        app.renderer?.forceContextLoss()
      } catch {
        /* context already lost */
      }
      app.renderer?.domElement?.remove()
      this.#options.onMessage?.('floor-dispose')
    }
  }
  #ready() {
    const a = this.#current
    return !!a && idle(a.app) && a.ready() && (this.#options.canLeave?.(a.app) ?? true)
  }
  nearby(): BuildingExit[] {
    if (this.loading || !this.#ready()) return []
    const { app, floor } = this.#current!
    return structuredClone(floor.exits.filter((x) => reachable(app.world, x)))
  }
  async start(floorId: string, entryId: string) {
    if (this.#disposed) return this.#fail('disposed')
    if (this.#current) return this.#fail('started')
    return this.#open(floorId, entryId)
  }
  async go(id: string) {
    if (this.#disposed) return this.#fail('disposed')
    if (this.loading) return this.#fail('loading')
    const exit = this.#current?.floor.exits.find((e) => e.id === id)
    if (!exit) return this.#fail('missing')
    if (!this.#ready()) return this.#fail('busy')
    if (!reachable(this.app!.world, exit)) return this.#fail('unreachable')
    return this.#open(exit.to.floor, exit.to.entry, exit)
  }
  cancel() {
    const job = this.#job
    if (!job) return
    this.#job = undefined
    this.#reason = 'cancelled'
    job.abort()
  }
  dispose() {
    if (this.#disposed) return
    this.#disposed = true
    this.cancel()
    this.#reason = 'disposed'
    const prior = this.#current
    this.#current = undefined
    this.#retire(prior?.app)
  }
  async #open(floorId: string, entryId: string, exit?: BuildingExit) {
    if (this.loading) return this.#fail('loading')
    const floor = this.#floors.get(floorId)
    if (!floor || !Object.hasOwn(floor.entries, entryId)) return this.#fail('destination')
    const entry = floor.entries[entryId]
    this.#reason = 'loading'
    const job = (this.#job = new AbortController())
    const { signal } = job
    const previous = this.#current
    const active = () => !signal.aborted && this.#job === job && !this.#disposed
    let failure: BuildingReason = 'load'
    let next: Runtime | undefined
    let canvases: Set<Element> | undefined
    try {
      // Cancellation completes immediately, including when a loader ignores the signal.
      const source =
        typeof floor.plan === 'function'
          ? await Promise.race([
              floor.plan(signal),
              new Promise<undefined>((resolve) => {
                if (signal.aborted) resolve(undefined)
                else signal.addEventListener('abort', () => resolve(undefined), { once: true })
              }),
            ])
          : floor.plan
      if (!active()) return false
      if (exit) {
        if (!this.#ready()) return this.#fail('busy')
        if (!reachable(previous!.app.world, exit)) return this.#fail('unreachable')
      }
      failure = 'destination'
      const preflight = compile(source)
      if (!landing(preflight, entry)) return this.#fail('destination')
      const { mountFloor = mount, canLeave: _, onChange: __, storageKey, onUse, ...opts } = this.#options
      const key =
        storageKey === false
          ? false
          : JSON.stringify(['building', storageKey ?? '', this.#buildingId, floor.id])
      let until = 0
      failure = 'mount'
      canvases = new Set(Array.from(this.#stage.children ?? []))
      next = mountFloor(this.#stage, preflight.plan, {
        ...opts,
        storageKey: key,
        onUse(target) {
          until = performance.now() + 700
          onUse?.(target)
        },
      })
      if (!active()) return false
      // Saved furniture can obstruct a previously clear entry.
      const {
        at: [x, z],
        yaw,
        pitch = -6,
        y = 0,
      } = entry
      failure = 'destination'
      if (!landing(next.world, entry)) return this.#fail('destination')
      next.world.player.y = y
      if (!next.poseAt(x, z, yaw, pitch)) return this.#fail('destination')
      if (!active()) return false
      // No await during the swap. A failed mount leaves the original runtime intact.
      const app = next
      this.#current = { floor, app, ready: () => !!app.canTravel || performance.now() >= until }
      next = undefined
      canvases = undefined
      this.#retire(previous?.app)
      this.#reason = 'ok'
    } catch {
      return active() ? this.#fail(failure) : false
    } finally {
      if (this.#job === job) this.#job = undefined
      this.#retire(next)
      if (canvases) discardCanvases(this.#stage, canvases)
    }
    this.#options.onChange?.(this.#current.app, floor.id)
    return true
  }
}
