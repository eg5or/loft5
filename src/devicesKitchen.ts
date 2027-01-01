import * as T from 'three'
import type { World } from './world.js'
import type { Loose } from './furniture.js'
import { supportAt, type Thing } from './devicesState.js'
import { liquid, outflow } from './devicesFluid.js'
import { spillTrail, type ReceivePour } from './devicesSpill.js'
import { mugSteam } from './steam.js'

function vessel(p: Loose, g: T.Group, state: Thing) {
  const [w, h, d] = p.size,
    bottle = p.kind === 'bottle'
  const r = bottle ? Math.min(w, d) : Math.min(w * 0.72, d)
  const holder = new T.Group()
  holder.position.x = bottle ? 0 : -w * 0.14
  const profile = bottle
    ? [
        [0.38, -0.472],
        [0.464, -0.421],
        [0.464, 0.109],
        [0.435, 0.166],
        [0.219, 0.233],
        [0.148, 0.29],
        [0.148, 0.444],
      ]
    : [
        [0.399, -0.386],
        [0.428, 0.455],
        [0.428, 0.493],
      ]
  const inner = profile.map(([x, y]) => [x * r, y * h])
  const drink = liquid(inner),
    [radius, lip] = inner[inner.length - 1]
  const flow = outflow({ x: radius, z: radius, y: lip, narrow: bottle })
  let cap: T.Object3D | undefined
  if (bottle) {
    const glass = g.children[0] as T.Mesh<T.LatheGeometry, T.MeshStandardMaterial>
    const pts = glass.geometry.parameters.points
    glass.geometry.dispose()
    // With the stopper off the outer shell needs a real hole through the neck.
    glass.geometry = new T.LatheGeometry(
      [...pts.slice(0, -1), new T.Vector2(radius, lip), new T.Vector2(radius, lip - 0.012)],
      36,
    )
    Object.assign(glass.material, {
      metalness: 0.1,
      transparent: true,
      opacity: 0.37,
      roughness: 0.19,
      depthWrite: false,
      side: T.DoubleSide,
      forceSinglePass: true,
    })
    glass.renderOrder = 2
    cap = g.children[1]
  } else {
    // Remove the static top disk used only in the lightweight prop.
    const disk = g.children[2] as T.Mesh<T.BufferGeometry, T.Material>
    disk.removeFromParent()
    disk.geometry.dispose()
    disk.material.dispose()
  }
  holder.add(drink.mesh)
  g.add(holder)
  return {
    p,
    g,
    state,
    drink,
    holder,
    flow,
    radius,
    lip,
    cap,
    center: new T.Vector3(),
    normal: new T.Vector3(),
    last: -1,
    rest: 0,
  }
}
export type Cup = ReturnType<typeof vessel>

// Integrate the crossing of a falling parcel with the receiver's actual mouth.
// A partial fill returns the remainder to the free jet, including its momentum.
export function catchPour(cups: Cup[], source: Cup, dirty: () => void): ReceivePour {
  const v = new T.Vector3(),
    hit = new T.Vector3(),
    mix = new T.Color()
  return (p, speed, dt, floor, ml, tint, clear) => {
    for (const c of cups) {
      const t = c.state
      if (
        c === source ||
        t.broken ||
        t.sealed ||
        t.amount >= t.capacity ||
        c.normal.y <= 0.1 ||
        floor >= c.center.y
      )
        continue
      const a = v.subVectors(p, c.center).dot(c.normal)
      const b = -speed.dot(c.normal)
      const gravity = 4.905 * c.normal.y
      if (a < 0 || a > b * dt + gravity * dt * dt) continue
      const time = (Math.sqrt(b * b + 4 * gravity * a) - b) / (2 * gravity)
      hit.copy(p).addScaledVector(speed, time)
      hit.y -= 4.905 * time * time
      if (hit.distanceToSquared(c.center) > c.radius * c.radius) continue
      const take = Math.min(ml, t.capacity - t.amount)
      t.color = mix
        .setHex(t.color)
        .lerp(tint, take / (t.amount + take))
        .getHex()
      t.water = clear && (t.amount < 0.001 || t.water)
      t.amount += take
      dirty()
      return ml - take
    }
    return ml
  }
}

export function kitchen(scene: T.Scene, w: World, groups: Map<string, T.Group>, noise: () => void) {
  const cups: Cup[] = []
  for (const p of w.props) {
    const state = w.devices.things.get(p.id),
      group = groups.get(p.id)
    if (state?.capacity && group) cups.push(vessel(p, group, state))
  }
  if (!cups.length) return
  const motion = typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-reduced-motion: reduce)')
  const reduced = motion?.matches ?? false
  const steam = mugSteam(scene, cups)
  const floor = (x: number, y: number, z: number) => supportAt(w, x, y, z)
  const trail = spillTrail(scene, undefined, reduced, floor)
  const receivers = cups.map((c) => catchPour(cups, c, w.dirty))
  const patches = w.devices.patches
  for (const a of patches)
    trail.wet.land(
      { p: new T.Vector3(a.x, a.y, a.z), floor: a.y, tint: new T.Color(a.color), clear: a.water, ml: a.ml },
      false,
      (a.y < 0.054 ? 260 : 83) - a.life,
    )
  let timing = 0,
    wetElapsed = 0,
    wasActive = false
  let prevRevision = w.revision
  function syncWet() {
    patches.length = 0
    for (const a of trail.wet.patches) {
      if (!a.ml) continue
      const life = (a.floor < 0.054 ? 260 : 83) - trail.wet.now + a.since
      const { x, z } = a.origin
      if (life > 0)
        patches.push({ x, y: a.floor, z, ml: a.ml, color: a.color.getHex(), water: a.clear, life })
    }
  }
  function update(dt: number, camera?: T.Camera, volume = true) {
    let pouring = false
    timing = Math.max(0, timing - dt)
    for (let i = 0; i < cups.length; i++) {
      const c = cups[i],
        { p, state, holder, drink, flow } = c
      if (state.broken) {
        if (state.amount > 0) {
          trail.wet.land({
            p: new T.Vector3(p.x, p.y, p.z),
            floor: floor(p.x, p.y, p.z),
            ml: state.amount,
            tint: new T.Color(state.color),
            clear: state.water,
          })
          state.amount = 0
          syncWet()
          w.dirty()
        }
        continue
      }
      const held = w.player.held === p
      if (c.cap) c.cap.visible = state.sealed
      // Idle vessels keep their cached plane. Re-evaluate the rim if its support moved.
      if (c.last === state.amount && !p.moving && !held && c.rest > 1.3 && w.revision === prevRevision)
        continue
      if (held || p.moving || c.last !== state.amount) c.rest = 0
      else c.rest += dt
      c.last = state.amount
      holder.updateWorldMatrix(true, false)
      c.normal.set(0, 1, 0).transformDirection(holder.matrixWorld)
      c.center.set(0, c.lip, 0).applyMatrix4(holder.matrixWorld)
      drink.set(state.amount / state.capacity, state.color, state.water)
      drink.step(holder, dt, reduced)
      if (state.sealed || !state.amount || dt <= 0) {
        flow.reset()
        continue
      }
      const jet = flow.step(
        dt,
        holder,
        state.amount,
        drink.section,
        state.amount / state.capacity,
        drink.normal,
      )
      if (!jet) continue
      state.amount = Math.max(0, state.amount - jet.volume)
      if (state.amount < 0.005) state.amount = 0
      w.dirty()
      trail.emit(jet.origin, jet.velocity, jet.rate, state.color, state.water, receivers[i])
      pouring = true
      if (timing <= 0) {
        noise()
        timing = 0.095 + Math.min(0.2, 1.3 / jet.rate)
      }
    }
    const active = pouring || trail.active
    trail.update(dt, 1)
    steam?.update(dt, camera, volume && !motion?.matches)
    // Persist only settled patches and current levels; transient droplets are GPU decoration.
    wetElapsed += dt
    if (active || wasActive || (wetElapsed > 1 && patches.length)) {
      if (wetElapsed > 1) {
        wetElapsed = 0
        for (const [i, p] of trail.wet.patches.entries())
          if (p.ml && Math.abs(floor(p.origin.x, p.floor + 0.002, p.origin.z) - p.floor) > 0.01)
            trail.wet.expire(i)
      }
      syncWet()
      w.dirty()
    }
    prevRevision = w.revision
    wasActive = active
  }
  function dispose() {
    steam?.dispose()
    trail.dispose()
  }
  return { update, wet: trail.wet, dispose }
}
