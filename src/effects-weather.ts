import * as T from 'three'
import type { Aperture } from './effects-bake.js'
import type { EffectSettings } from './effects.js'

/** One shared clock and sky model for direct light, glass, reflection and room bounce.
 * East is +X. The arc leans south at noon so a north-facing pane stays in shade. */
export function skyAt(hour: number, weather: EffectSettings['weather']) {
  const phase = ((hour - 6) * Math.PI) / 12
  const altitude = Math.sin(phase)
  const day = T.MathUtils.smoothstep(altitude, -0.15, 0.26)
  const clear = weather === 'clear' ? 1 : weather === 'snow' ? 0.7 : 0.46
  const sunset = (1 - T.MathUtils.smoothstep(Math.abs(altitude), 0.02, 0.47)) * clear
  const direction = new T.Vector3(Math.cos(phase), altitude * 0.78, altitude * 0.63).normalize()
  const tint = new T.Color('#96b5ff').lerp(new T.Color('#fff5e3'), day).lerp(new T.Color('#ff9d59'), sunset)
  const sky = new T.Color('#5573b8')
    .multiplyScalar(0.19)
    .lerp(new T.Color('#93c7ff').multiplyScalar(1.63), day * clear)
    .lerp(new T.Color('#ff9862'), sunset * 0.71)
  if (weather !== 'clear') sky.lerp(new T.Color('#b6cadd').multiplyScalar(0.053 + day * clear), 0.6)
  return {
    day,
    sunset,
    tint,
    sky,
    direction,
    light: day * clear,
    beam: Math.max(0, altitude) ** 0.45 * clear ** 4,
  }
}

export function skyUniforms() {
  return {
    loftWeather: { value: 0 },
    loftClock: { value: 0 },
    loftDay: { value: 1 },
    loftSky: { value: new T.Color() },
    loftSun: { value: new T.Vector3() },
    loftTint: { value: new T.Color() },
    loftBeam: { value: 0 },
  }
}

export function glazing(pane: Aperture, sky: ReturnType<typeof skyUniforms>) {
  return new T.ShaderMaterial({
    name: 'loft5/glazing',
    uniforms: {
      ...sky,
      loftNormal: { value: pane.normal },
      loftSize: { value: new T.Vector2(pane.width, pane.height) },
    },
    vertexShader: `
      varying vec3 panePoint;
      varying vec2 paneUV;
      void main() {
        paneUV = uv;
        panePoint = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(panePoint, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 panePoint;
      varying vec2 paneUV;
      uniform vec2 loftSize;
      uniform vec3 loftSky, loftSun, loftNormal, loftTint;
      uniform float loftClock, loftWeather, loftDay, loftBeam;

      float noiseAt(vec2 p) {
        vec3 a = fract(p.xyx * vec3(.1031,.103,.0973));
        a += dot(a,a.yzx + 33.33);
        return fract((a.x + a.y) * a.z);
      }
      float mist(vec2 p) {
        vec2 i = floor(p);
        vec2 f = smoothstep(vec2(0.), vec2(1.), fract(p));
        return mix(mix(noiseAt(i), noiseAt(i + vec2(1.,0.)), f.x),
                   mix(noiseAt(i + vec2(0.,1.)), noiseAt(i + 1.), f.x), f.y);
      }

      // Each street lies at a different distance beyond the real glazing. Moving
      // next to a window produces parallax without exterior scene draw calls.
      vec3 street(vec3 behind, vec2 p, float seed, float haze) {
        float block = floor(p.x);
        float type = noiseAt(vec2(block, seed));
        float units = 3. + floor(type * 5.);
        float roof = floor(4. + 5. * noiseAt(vec2(seed, block))) - 7.;
        float height = p.y - roof;
        float u = fract(p.x) * units;
        float upper = step(.36 * units, u) * step(u, .55 * units);
        float stack = .31 * step(abs(u - .73 * units),.115);
        float mast = .83 * step(abs(u - (.367 + type * .17) * units),.012) * step(.47,type);
        float silhouette = max(max(mast,stack),max(.38 * upper, .11 * step(.06, u) * step(u, units - .06)));
        if (height > silhouette) return behind;
        vec2 uv = vec2(u, height);
        float tenant = noiseAt(floor(uv) + vec2(block * 13., seed));
        vec2 cell = fract(uv);
        float wallShade = .62 + .28 * smoothstep(.08, .12, fract(u / units));
        wallShade += .14 * step(.89, cell.y) - .16 * step(cell.y, .09);
        vec3 masonry = mix(vec3(.33,.17,.13), vec3(.56,.51,.43), type) * wallShade;
        vec3 color = masonry * (loftSky + loftTint * (.048 + .37 * loftDay));
        if (height < -.14 && abs(cell.x - .5) < .253 && abs(cell.y - .54) < .298) {
          float bars = step(.023,abs(cell.x - .5)) * step(.027,abs(cell.y - .66));
          vec3 lamp = vec3(1.,.51,.19) * (1.1 + tenant) * step(.55 + .38 * loftDay, tenant);
          color = mix(color, lamp + loftSky * (.15 + tenant * .31), bars);
        }
        if (height > .045) color *= .48;
        if (height < -.04 && height > -.12) color *= .64;
        if (height < -.15 && height > -.245) color += loftTint * .16 * loftDay;
        if (loftWeather > 1.5 && abs(height - silhouette) < .09) color = loftSky * 1.2;
        return mix(color, loftSky, haze);
      }

      float flakes(vec2 p, float speed) {
        p += vec2(.23, .95) * loftClock * speed;
        p.x += .23 * sin(1.36 * loftClock + p.y * .83);
        vec2 id = floor(p);
        vec2 offset = vec2(noiseAt(id), noiseAt(id + 19.)) - .5;
        float radius = .019 + .046 * noiseAt(id + 32.);
        return 1. - smoothstep(.006, radius, length(fract(p) - .5 - offset * .79));
      }
      float rain(vec2 p) {
        // Offset both phase and speed per column or a row of streaks turns
        // into a horizontal band as it falls behind a wide pane.
        float lane = (p.x + .162 * p.y) * 22.;
        float seed = noiseAt(vec2(floor(lane), 13.));
        float drop = p.y * 1.9 + seed + loftClock * (6.2 + 3.4 * seed);
        float wet = noiseAt(vec2(floor(lane),floor(drop)));
        vec2 local = abs(fract(vec2(lane,drop)) - .5);
        float width = clamp(.4 * fwidth(lane),.105,.38);
        float streak = (1. - smoothstep(.014,width,local.x)) * (.106 / width);
        return streak * (1. - smoothstep(.008,.11 + .045 * wet,local.y)) * step(.34,wet);
      }

      void main() {
        vec3 ray = normalize(panePoint - cameraPosition);
        vec3 tangent = vec3(loftNormal.z, 0., -loftNormal.x);
        vec2 metre = vec2(dot(panePoint, tangent), panePoint.y);
        float cosine = max(.025, -dot(ray, loftNormal));
        vec2 slope = vec2(dot(ray, tangent), ray.y) / cosine;
        vec2 edges = min(paneUV, 1. - paneUV) * loftSize;
        float border = min(edges.x, edges.y);
        float dew = 0., drops = 0.;
        if (loftWeather > .5) {
          float cloud = mist(3.2 * metre) + .43 * mist(13. * metre);
          dew = (1. - smoothstep(.0,.32,border)) * (.13 + .36 * cloud);
          if (loftWeather < 1.5) {
            vec2 grid = metre * vec2(27., 9.);
            grid.y += loftClock * (.19 + .56 * noiseAt(vec2(floor(grid.x), 7.)));
            vec2 id = floor(grid);
            vec2 bead = fract(grid) - .5 + vec2(noiseAt(id) - .5, noiseAt(id + 29.) - .5) * .52;
            bead.y *= 2.17;
            drops = (1. - smoothstep(.061, .167, length(bead))) * step(.28, noiseAt(id + 7.));
            slope += bead * drops * .63;
            dew += .14 * (1. - smoothstep(.01,.035,abs(bead.x))) * step(0.,bead.y);
          } else dew += .57 * (1. - smoothstep(0.,.001 + .094 * cloud, paneUV.y * loftSize.y));
        }
        float low = 1. - smoothstep(-.07, .56, ray.y);
        vec3 color = loftSky * (.78 + low * .43) + loftTint * low * (.038 + .53 * loftDay);
        float solar = max(0., dot(ray, loftSun));
        color += loftTint * (pow(solar, 19.) * .62 + pow(solar, 700.) * 6.) * loftBeam;
        float overcast = step(.5, loftWeather);
        vec2 scale = vec2(12., 3.2);
        color = street(color, (metre + 66. * slope) / scale + vec2(41., -.74), 6., .58 + .27 * overcast);
        color = street(color, (metre + 32. * slope) / scale + vec2(21., .31), 9., .25 + .34 * overcast);
        color = street(color, (metre + 16. * slope) / scale + vec2(3., 1.28), 4., .06 + .2 * overcast);
        vec2 nearPoint = metre + slope * 1.4;
        if (loftWeather > 1.5) {
          float snow = flakes(nearPoint * 3.2, 1.3) + flakes((metre + 4. * slope) * 4.1, 1.64);
          color += vec3(.46,.64,.78) * snow * (.42 + loftDay);
        } else if (loftWeather > .5) {
          color += vec3(.62,.8,.96) * (.18 * rain(nearPoint) + .16 * drops);
        }
        float grazing = pow(1. - cosine, 4.);
        color = mix(color, .78 * loftSky + vec3(.067,.091,.11), clamp(dew + .28 * grazing,0.,.8));
        color *= .69 + .31 * smoothstep(0., .045, border);
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

/** Weather is synthesized locally. No network samples and no context before an
 * explicit user gesture. Gusts and isolated raindrop transients share one loop. */
export function ambience() {
  let audio: AudioContext | undefined, source: AudioBufferSourceNode | undefined
  let filter: BiquadFilterNode, level: GainNode, pan: StereoPannerNode
  let muted = true,
    disposed = false
  function unlock() {
    if (disposed || muted || typeof AudioContext === 'undefined') return
    if (!audio) {
      try {
        audio = new AudioContext()
      } catch {
        // Embedded browsers may deny audio even on a trusted gesture.
        return
      }
      const buffer = audio.createBuffer(1, audio.sampleRate * 7, audio.sampleRate)
      const pcm = buffer.getChannelData(0)
      let impulse = 0
      for (let i = 0; i < pcm.length; i++) {
        impulse = Math.random() < 24 / audio.sampleRate ? Math.random() : impulse * 0.988
        const wind = 0.19 + 0.057 * Math.sin((i / pcm.length) * Math.PI * 6)
        pcm[i] = (Math.random() * 2 - 1) * (wind + 0.74 * impulse)
      }
      source = audio.createBufferSource()
      source.buffer = buffer
      source.loop = true
      filter = audio.createBiquadFilter()
      filter.type = 'lowpass'
      level = audio.createGain()
      level.gain.value = 0
      pan = audio.createStereoPanner()
      source.connect(filter).connect(pan).connect(level).connect(audio.destination)
      source.start()
    }
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
  }
  function update(settings: EffectSettings, distance: number, side: number) {
    muted = settings.muted
    if (!audio || audio.state === 'closed') return
    const rain = settings.weather === 'rain'
    const volume = rain ? 0.41 : settings.weather === 'snow' ? 0.18 : 0.073
    const time = audio.currentTime
    const proximity = 1 / (1 + distance * 0.56)
    level.gain.setTargetAtTime(muted ? 0 : volume * proximity, time, 0.09)
    filter.frequency.setTargetAtTime((rain ? 3600 : 710) * (0.32 + proximity), time, 0.22)
    pan.pan.setTargetAtTime(side * 0.66, time, 0.11)
  }
  function pause() {
    if (audio) level.gain.setTargetAtTime(0, audio.currentTime, 0.023)
  }
  function dispose() {
    disposed = true
    source?.stop()
    source?.disconnect()
    if (audio) void audio.close().catch(() => {})
    source = undefined
    audio = undefined
  }
  return { unlock, pause, update, dispose }
}
