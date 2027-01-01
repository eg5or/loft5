import * as T from 'three'
import { skyline } from './atmosphere-sky.js'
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
  const direction = new T.Vector3(
    Math.cos(phase),
    altitude * 0.78,
    altitude * (0.315 + 0.315 * altitude ** 4),
  ).normalize()
  const tint = new T.Color('#96b5ff').lerp(new T.Color('#fff5e3'), day).lerp(new T.Color('#ff9d59'), sunset)
  // The warm solar disc is direct light. The vault stays cool in twilight,
  // with a short afterglow even after the sun has dropped below the window.
  const twilight = 1 - T.MathUtils.smoothstep(Math.abs(altitude), 0.06, 0.4)
  const sky = new T.Color('#577ec6')
    .multiplyScalar(0.27)
    .lerp(new T.Color('#93c7ff').multiplyScalar(1.63), day * clear)
    .lerp(new T.Color('#829fec').multiplyScalar(0.56), twilight * (1 - day))
    .lerp(new T.Color('#ffd0ab'), sunset * day * 0.24)
  if (weather !== 'clear')
    sky.lerp(new T.Color('#b6cadd').multiplyScalar(0.085 + 0.16 * twilight + day * clear), 0.6)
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

export function glazing(pane: Aperture, sky: ReturnType<typeof skyUniforms>, city: T.Texture) {
  return new T.ShaderMaterial({
    name: 'loft5/glazing',
    uniforms: {
      ...sky,
      loftCity: { value: city },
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

      ${skyline}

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
          vec2 swirl=metre-vec2(.45,1.3);
          float arc=abs(length(swirl*vec2(.69,1.))-.387);
          float wipe=1.-smoothstep(.043,.13,arc);
          dew = (1.-.77*wipe) * ((1. - smoothstep(.0,.32,border)) * (.13 + .36 * cloud)
            + .145*smoothstep(.71,1.12,cloud));
          if (loftWeather < 1.5) {
            vec2 grid = metre * vec2(27., 9.);
            float lane=noiseAt(vec2(floor(grid.x),7.));
            grid.y += lane*31.+loftClock*(.16+.68*lane)+.09*sin(2.1*loftClock+lane*37.);
            vec2 id = floor(grid);
            vec2 bead = fract(grid) - .5 + vec2(noiseAt(id) - .5, noiseAt(id + 29.) - .5) * .52;
            bead.y *= 2.17;
            float radius=.034+.173*noiseAt(id+8.);
            float dropMask = 1.-smoothstep(radius*.5,radius,length(bead));
            drops = dropMask * step(.26, noiseAt(id + 7.));
            slope += bead * drops * .63;
            vec2 fine=vec2(metre.x+.09*metre.y,metre.y)*103.;
            vec2 grains=fract(fine)-.5 + .54*(vec2(noiseAt(floor(fine)),noiseAt(floor(fine)+5.))-.5);
            float dewPoint=(1.-smoothstep(.01,.152,length(grains)))*step(.78,noiseAt(floor(fine)+4.));
            drops+=.71*dewPoint*(1.-smoothstep(.3,1.5,fwidth(fine.x)));
            dew += .14 * (1. - smoothstep(.01,.035,abs(bead.x))) * step(0.,bead.y)*step(.26,noiseAt(id+7.));
          } else dew += .57 * (1. - smoothstep(0.,.001 + .094 * cloud, paneUV.y * loftSize.y));
        }
        vec3 color=citySky(ray,metre,slope);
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
