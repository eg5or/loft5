import type { Quality } from './types.js'

/** Hysteresis counts active, visible frames only. Shader warm-up and OS sleep do not drive changes. */
export function qualityController(initial: Quality) {
  const tiers: Quality[] = ['low', 'medium', 'high']
  let tier = tiers.indexOf(initial),
    slow = 0,
    fast = 0,
    elapsed = 0,
    frames = 0,
    hold = 2
  function reset(value = tiers[tier]) {
    tier = tiers.indexOf(value)
    slow = fast = elapsed = frames = 0
    hold = 2
  }
  function sample(delta: number, active: boolean) {
    if (!active || !Number.isFinite(delta) || delta <= 0 || delta > 0.75) return tiers[tier]
    if (hold > 0) {
      hold -= delta
      return tiers[tier]
    }
    elapsed += delta
    frames++
    if (elapsed >= 1) {
      const fps = frames / elapsed
      slow = fps < 20 ? slow + 1 : 0
      fast = fps > 49 ? fast + 1 : 0
      elapsed = frames = 0
      if (slow >= 2 && tier > 0) {
        reset(tiers[tier - 1])
        hold = 3
      } else if (fast >= 12 && tier < 2) {
        reset(tiers[tier + 1])
        hold = 6
      }
    }
    return tiers[tier]
  }
  return { sample, reset }
}
