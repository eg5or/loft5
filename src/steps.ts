// Adapted from workshop/contactGrain and shoeFoley. Render heel, rolled
// sole, grit and the material response to one short buffer per shoe and
// surface. Playback costs a single mono source, no oscillators or timers.
function impact(ctx: AudioContext, surface: string, right: boolean) {
  const hz = Math.min(24000, ctx.sampleRate)
  const buffer = ctx.createBuffer(1, Math.ceil(hz * 0.39), hz)
  const data = buffer.getChannelData(0)
  let seed = right ? 1349 : 5377
  function brush(time: number, duration: number, frequency: number, q: number, volume: number, rise = 0.006) {
    const start = Math.floor(time * hz),
      n = Math.min(data.length - start, Math.round(hz * duration))
    const attack = Math.max(1, Math.round(hz * rise))
    const w = 2 * Math.PI * Math.min(0.44, frequency / hz)
    const a = Math.sin(w) / (2 * q)
    const b = a / (1 + a),
      c = (2 * Math.cos(w)) / (1 + a),
      d = (a - 1) / (a + 1)
    const level = (0.36 * volume) / Math.sqrt(b)
    let prev = 0,
      last = 0,
      x1 = 0,
      x2 = 0
    for (let i = 0; i < n; ++i) {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0
      const x = seed / 0x80000000
      const next = b * (x - x2) + c * last + d * prev
      x2 = x1
      x1 = x
      prev = last
      last = next
      const v = i <= attack ? i / attack : (n - i) / (n - attack)
      data[start + i] += level * next * (i <= attack ? v * (2 - v) : v ** 3)
    }
  }
  function knock(time: number, frequency: number, decay: number, level: number) {
    const start = Math.floor(time * hz)
    const n = Math.min(data.length - start, Math.ceil(6.6 * decay * hz))
    const rate = Math.exp(-1 / (decay * hz))
    const w = Math.min(0.44, frequency / hz) * Math.PI * 2
    const a = 2 * rate * Math.cos(w),
      b = -rate * rate
    let x = 0,
      y = level * rate * Math.sin(w)
    for (let i = 0; i < n; ++i) {
      data[start + i] += y
      const next = a * y + b * x
      x = y
      y = next
    }
  }
  const roll = right ? 0.091 : 0.079
  brush(0, 0.203, 111, 1.26, 0.192, 0.009)
  brush(roll, 0.119, 213, 1.48, 0.091, 0.011)
  if (surface === 'tile') {
    knock(0, 133, 0.046, 0.066)
    knock(0.006, 644, 0.038, 0.047)
    knock(0.014, 1827, 0.028, 0.024)
    brush(roll, 0.124, 753, 1.61, 0.064)
  } else if (surface === 'concrete') {
    brush(0.002, 0.064, 734, 1.54, 0.158, 0.002)
    brush(roll + 0.021, 0.177, 924, 0.824, 0.064, 0.027)
    for (let i = 0; i < 5; ++i) brush(0.027 * i, 0.021, 1500 + i * 365, 1.88, 0.029, 0.0012)
  } else {
    knock(0, right ? 178 : 193, 0.036, 0.071)
    knock(roll, 286, 0.024, 0.034)
    brush(0.003, 0.087, 804, 2.1, 0.088)
    brush(roll, 0.126, 557, 3.8, 0.058, 0.021)
    if (surface === 'stair') knock(0.011, 394, 0.054, 0.036)
  }
  return buffer
}

export function footsteps() {
  let context: AudioContext | undefined,
    disposed = false
  const samples = new Map<string, AudioBuffer>()
  function unlock() {
    if (disposed || typeof AudioContext === 'undefined') return
    try {
      context ??= new AudioContext()
      if (context.state === 'suspended') void context.resume().catch(() => {})
    } catch {
      /* Audio may be disabled in an embedded viewer. */
    }
  }
  function play(surface: string, side: number, strength: number) {
    if (!context || context.state !== 'running' || disposed) return
    const key = surface + (side > 0 ? '.R' : '.L')
    if (!samples.has(key)) samples.set(key, impact(context, surface, side > 0))
    const source = context.createBufferSource(),
      gain = context.createGain()
    gain.gain.value = Math.min(1, strength * 0.78)
    source.buffer = samples.get(key)!
    source.playbackRate.value = 1 + side * 0.037
    source.connect(gain)
    if (context.createStereoPanner) {
      const pan = context.createStereoPanner()
      pan.pan.value = side * 0.14
      gain.connect(pan).connect(context.destination)
      source.onended = () => pan.disconnect()
    } else gain.connect(context.destination)
    source.start()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    if (context && context.state !== 'closed') void context.close().catch(() => {})
    samples.clear()
  }
  return { unlock, play, dispose }
}
