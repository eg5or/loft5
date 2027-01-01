import * as T from 'three'

/** One shared strip, 16 samples per metre. R = indirect light / albedo,
 * G = warmth of masonry or light source, B = emission, A = skyline mask.
 * Rows 0..79 contain a horizontal street, the rest are vertical façades.
 * Everything, including window interiors and contact shadows, is baked once. */
export function cityAtlas(seed = 71) {
  const width = 2048,
    height = 512,
    curb = 80
  const pixels = new Uint8Array(width * height * 4)
  // Keep the skyline layout independent of additions such as blinds and shutters.
  let decor = seed ^ 0x4034acd
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const detail = () => (decor = (Math.imul(decor, 1664525) + 1013904223) >>> 0) / 4294967296
  function rect(x: number, y: number, w: number, h: number, value: number, sand = 0.5, lamp = 0) {
    const x0 = Math.max(0, Math.floor(x)),
      y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(width, Math.floor(x + w)),
      y1 = Math.min(height, Math.floor(y + h))
    const r = Math.min(255, Math.round(value * 255)),
      g = Math.round(sand * 255),
      b = Math.min(255, Math.round(lamp * 255))
    for (let j = y0; j < y1; j++)
      for (let i = x0; i < x1; i++) {
        const n = (j * width + i) * 4
        pixels[n] = r
        pixels[n + 1] = g
        pixels[n + 2] = b
        pixels[n + 3] = 255
      }
  }

  // A warm shop lamp or a pool of light on the pavement. Emission takes
  // effect at twilight, not in the daylight albedo. Never write into sky.
  function pool(x: number, y: number, w: number, h: number, power: number) {
    for (let v = -h; v <= h; v++) {
      const row = y + v
      if (row < 0 || row >= height) continue
      const band = 1 - (v / h) ** 2
      for (let u = -w; u <= w; u++) {
        const fade = band - (u / w) ** 2
        if (fade <= 0) continue
        const n = (row * width + ((x + u) & (width - 1))) * 4
        if (pixels[n + 3]) pixels[n + 2] = Math.min(255, pixels[n + 2] + power * fade ** 3 * 255)
      }
    }
  }

  // The crown and ribs share a curved highlight, with reflected light at
  // the foot of the drum. Keep the lamp separate from the cool copper roof.
  function cupola(x: number, y: number) {
    rect(x - 35, y, 70, 5, 0.16)
    rect(x - 34, y + 4, 68, 2, 0.68, 0.54, 0.04)
    rect(x - 31, y + 6, 62, 33, 0.27, 0.56)
    for (let k = -2; k <= 2; k++) {
      const u = x + k * 11
      rect(u - 5, y + 6, 2, 31, 0.57, 0.63)
      rect(u + 4, y + 6, 1, 31, 0.09)
      rect(u - 4, y + 10, 8, 20, 0.047)
      for (let j = 0; j < 4; j++) {
        const r = 4 - Math.floor((j * j) / 4)
        rect(u - r, y + 30 + j, 2 * r, 1, 0.07)
      }
      rect(u - 3, y + 11, 6, 18, 0.19, 0.87, 0.52)
      rect(u - 2, y + 29, 4, 3, 0.15, 0.88, 0.24)
      rect(u - 1, y + 11, 1, 20, 0.09, 0.72, 0.02)
      rect(u - 3, y + 24, 6, 1, 0.09)
      rect(u - 4, y + 8, 8, 2, 0.74, 0.85, 0.17)
      pool(u, y + 11, 10, 17, 0.23)
    }
    rect(x - 32, y + 37, 64, 3, 0.14)
    rect(x - 35, y + 40, 70, 2, 0.59, 0.66, 0.05)
    rect(x - 33, y + 42, 66, 2, 0.26, 0.17)
    for (let j = 0; j < 38; j++) {
      const r = Math.round(32 * Math.sqrt(1 - (j / 38) ** 2))
      for (let i = -r; i < r; i++) {
        const s = i / r
        const light = 0.084 + 0.13 * (j / 38) + 0.32 * Math.exp(-13 * (s - 0.49) ** 2)
        rect(x + i, y + j + 44, 1, 1, light, 0.08)
      }
      for (const phase of [-0.9, -0.62, -0.2, 0.26, 0.65, 0.93]) {
        const u = x + Math.round(phase * r)
        rect(u - 1, y + j + 44, 1, 1, 0.07, 0.1)
        rect(u, y + j + 44, 1, 1, 0.47, 0.38, 0.017)
      }
    }
    rect(x - 7, y + 81, 14, 3, 0.19, 0.25)
    rect(x - 5, y + 84, 10, 8, 0.08, 0.21)
    for (let i = -3; i <= 3; i += 3) rect(x + i, y + 85, 1, 6, 0.44, 0.81, 0.5)
    rect(x - 7, y + 92, 14, 1, 0.51)
    rect(x - 4, y + 93, 8, 3, 0.17, 0.2)
    rect(x - 1, y + 96, 2, 11, 0.19, 0.22)
    rect(x - 2, y + 106, 4, 3, 0.74, 0.88, 0.9)
  }

  // Recessed windows with a sky gradient on the glazing. Slatted shutters,
  // curtain folds, furniture, lamps and transoms cast independent silhouettes.
  function interior(x: number, y: number, w: number, pane: number, glow: number, shade: number) {
    const warm = detail() < 0.18 ? 0.05 + detail() * 0.18 : 0.6 + detail() * 0.39
    const glaze = glow ? warm : 0.04
    const frame = 0.04 + 0.07 * detail()
    rect(x - 1, y - 1, w + 2, 27, frame)
    const lamp = Math.floor(4 + detail() * (w - 8))
    for (let j = 0; j < 24; j++) {
      const light = j < 21 ? 0.78 - j * 0.016 : 0.31
      rect(x, y + j, w, 1, pane * (0.53 + j * 0.063), glaze, glow * light)
    }
    if (glow) {
      pool(x + lamp, y + 10, 10, 13, glow * 0.55)
      rect(x + lamp, y + 3, 1, 6, 0.038)
      rect(x + lamp - 2, y + 9, 5, 3, 0.32, warm, glow)
    }
    if (shade >= 0) {
      for (let h = 0; h <= shade; h++)
        rect(x, y + 23 - h, w, 1, h % 2 ? 0.23 : 0.16, 0.55, glow * (h % 2 ? 0.19 : 0.11))
    } else {
      for (const side of [-1, 1]) {
        const depth = 1 + detail() * w * 0.25
        for (let i = 0; i < depth; i++) {
          const u = x + (side < 0 ? i : w - i - 1)
          rect(u, y, 1, 24, 0.14 + detail() * 0.19, 0.64, glow * (0.11 + 0.39 * detail()))
        }
      }
    }
    if (detail() < 0.71) {
      const u = x + Math.floor(detail() * (w - 6))
      rect(u, y, 6, 4, 0.05)
      rect(u + 2, y + 3, 2, 6, 0.047)
      rect(u + 1, y + 6, 4, 2, 0.056)
    }
    rect(x + w / 2 - 1, y, 2, 24, frame)
    rect(x, y + 16, w, 1, frame)
    rect(x, y + 23, w, 1, 0.05)
  }

  for (let block = 0; block < 8; block++) {
    const origin = block * 256,
      top = 209 + Math.floor(rand() * 118),
      bays = 5 + Math.floor(rand() * 3)
    const value = 0.28 + rand() * 0.32,
      stone = rand()
    const column = Math.floor(248 / bays)
    const wall = (x: number, y: number, w: number, h: number, light: number) =>
      rect(origin + x, y, w, h, light * value, stone)

    // Mortar and chisel marks have a world scale, independent of screen size.
    const brick = stone > 0.45
    const course = brick ? 2 : 7
    const joint = brick ? 6 : 17
    wall(0, curb, 256, top - curb, 0.79)
    for (let y = curb; y < top; y += course) {
      const start = ((y / course) & 1) * Math.floor(joint / 2)
      for (let i = -start; i < 256; i += joint) {
        const lo = Math.max(0, i)
        const span = Math.min(256, i + joint - 1) - lo
        const light = 0.85 + detail() * 0.2
        wall(lo, y, span, Math.min(top - y, course - 1), light)
      }
    }
    for (let i = 0; i < 2; i++) {
      const u = i * 244
      wall(u, curb, 5, top - curb, 0.38)
      wall(u + 5, curb, 6, top - curb, 0.88)
      wall(u + 10, curb, 1, top - curb, 1.28)
      for (let y = curb; y < top; y += 9) wall(u + 5, y, 6, 1, 0.4)
      // Drain pipes and brackets
      rect(origin + u + 2, curb, 2, top - curb, 0.064, 0.17)
      for (let y = curb; y < top; y += 26) rect(origin + u + 2, y, 3, 1, 0.52, 0.45)
    }
    wall(0, top - 10, 256, 8, 0.42)
    wall(0, top - 7, 256, 2, 0.73)
    for (let t = 0; t < 254; t += 6) wall(t, top - 5, 3, 2, 0.96)
    wall(0, top - 3, 256, 3, 1.36)
    rect(origin + 2, top, 251, 3, 0.18)
    const roof = top + 3
    if (block % 3 === 0) {
      for (let y = 0; y < 19; y++) {
        rect(origin + 3 + y, roof + y, 250 - 2 * y, 1, 0.17 + y * 0.006, 0.23)
        for (let x = 25; x < 232; x += 16) rect(origin + x, roof + y, 1, 1, 0.37, 0.16)
      }
      rect(origin + 20, roof + 19, 216, 1, 0.55, 0.29)
      for (let x = 28; x < 236; x += 47) {
        wall(x, roof + 4, 16, 12, 0.76)
        const lit = detail() < 0.35 ? 0.32 : 0
        rect(origin + x + 3, roof + 5, 10, 9, 0.094, 0.79, lit)
        rect(origin + x + 8, roof + 5, 1, 9, 0.06)
        wall(x - 2, roof + 16, 20, 2, 1.39)
        for (let j = 0; j < 8; j++) wall(x + j, roof + 18 + j, 16 - 2 * j, 1, 0.49)
      }
    } else {
      for (let x = 8; x < 250; x += 14) rect(origin + x, roof, 1, 7, 0.1)
      rect(origin + 8, roof + 6, 239, 1, 0.09)
      wall(75, roof, 89, 13, 0.63)
      wall(75, roof, 18, 13, 0.38)
      wall(73, roof + 13, 94, 2, 0.8)
      for (let t = 0; t < 4; t++) wall(139, roof + 3 + t * 2, 17, 1, 0.27)
    }
    const shaft = origin + 34 + Math.floor(rand() * 187)
    rect(shaft, roof, 10, 26, 0.19)
    rect(shaft + 7, roof, 3, 26, 0.39)
    rect(shaft - 2, roof + 26, 14, 2, 0.14)
    if (block % 2) {
      const antenna = origin + 107 + Math.floor(rand() * 42)
      rect(antenna, roof, 1, 48, 0.09)
      for (let i = 0; i < 3; i++) rect(antenna - 6, roof + 40 - i * 3, 13, 1, 0.09)
    }
    if (block === 1 || block === 6) cupola(origin + 122, roof)

    for (let y = top - 53, level = 0; y > -52; y -= 51, level++) {
      const shop = y >= curb && y < curb + 51
      if (y >= curb) {
        wall(0, y + 1, 254, 2, 0.58)
        wall(0, y + 3, 254, 1, 1.29)
        if (shop) wall(0, curb, 256, y + 4 - curb, 0.44)
      }
      for (let i = 0; i < bays; i++) {
        const half = block % 2 ? 12 : 10,
          x = 7 + Math.floor(column * (i + 0.5)) - half
        const pane = 0.045 + rand() * 0.115,
          glow = rand() < 0.33 ? 0.24 + rand() * 0.74 : 0,
          shade = rand() < 0.38 ? Math.floor(rand() * 17) : -1
        if (y < curb) continue
        const u = x + origin
        // Reveals, cornice shadow and sill.
        wall(x - 3, y + 8, half * 2 + 5, 31, 0.67)
        wall(x - 3, y + 9, 2, 29, 1.32)
        wall(x + 2 * half, y + 10, 1, 26, 0.23)
        wall(x - 2, y + 35, half * 2 + 4, 4, 0.4)
        wall(x - 4, y + 39, half * 2 + 8, 2, 1.35)
        wall(x - 3, y + 5, half * 2 + 5, 3, 0.51)
        wall(x - 3, y + 8, half * 2 + 6, 2, 1.46)
        if (shop) {
          rect(u - 1, curb + 2, 2 * half + 2, y + 34 - curb, 0.06)
          rect(u, curb + 4, 2 * half, y + 29 - curb, 0.21, 0.85, glow * 0.42 + 0.12)
          rect(u + half, curb + 2, 1, y + 32 - curb, 0.06)
          rect(u - 5, y + 25, half * 2 + 10, 7, 0.14, 0.93)
          rect(u - 5, y + 25, half * 2 + 10, 1, 0.5, 0.93, 0.53)
          continue
        }
        interior(u + 1, y + 11, half * 2 - 2, pane, glow, shade)
        if (glow) pool(u + half, y + 10, half + 3, 7, 0.095 * glow)
        if (i % 3 === 0 && (block + level) % 2 === 0) {
          for (let bar = -3; bar < half * 2 + 4; bar += 3) rect(u + bar, y + 7, 1, 12, 0.044)
          rect(u - 4, y + 18, half * 2 + 8, 1, 0.065)
          rect(u - 6, y + 5, half * 2 + 12, 3, 0.145)
          wall(x - 6, y + 8, half * 2 + 12, 1, 1.29)
          if (detail() < 0.5) {
            rect(u + 2, y + 15, 11, 4, 0.28, 0.99)
            for (let j = 0; j < 11; j++) rect(u + 2 + j, y + 19, 1, 1 + detail() * 4, 0.074)
          }
        }
      }
    }
  }
  // Road below the apartment. One row spans 25 cm of street depth.
  rect(0, 0, width, curb, 0.095, 0.22)
  for (const y of [0, 64]) {
    rect(0, y, width, 16, 0.16, 0.27)
    for (let x = 0; x < width; x += 16) {
      for (let v = 0; v < 16; v += 4) rect(x, y + v, 15, 3, 0.22 + 0.15 * detail(), 0.44)
    }
    rect(0, y === 0 ? 15 : 64, width, 1, 0.58, 0.5)
  }
  for (let i = 0; i < width; i += 512) {
    for (let t = 0; t < 6; t++) rect(i + t * 80 + 60, 39, 39, 1, 0.51)
    for (let t = 0; t < 10; t++) rect(i, 17 + 5 * t, 43, 2, 0.49)
    for (let t = 0; t < 2; t++) {
      const x = i + 96 + t * 256
      pool(x, 65, 93, 30, 0.27)
      rect(x - 2, 65, 5, 1, 0.35, 0.86, 0.98)
      pool(x + 131, 12, 87, 16, 0.2)
    }
  }

  const atlas = new T.DataTexture(pixels, width, height)
  atlas.wrapS = T.RepeatWrapping
  atlas.magFilter = T.LinearFilter
  atlas.minFilter = T.LinearMipmapLinearFilter
  atlas.generateMipmaps = true
  atlas.name = 'loft5/city'
  atlas.needsUpdate = true
  return atlas
}

export const skyline = `
  uniform sampler2D loftCity;

  vec3 street(vec3 behind, vec2 metres, float haze, vec3 bounce, float lit) {
    vec2 uv=metres/vec2(128.,32.)+vec2(.0,.5);
    vec4 facade=texture2D(loftCity,uv);
    vec3 surface=mix(vec3(.54,.72,.95),vec3(1.,.61,.38),facade.g);
    vec3 light=mix(vec3(.51,.76,1.),vec3(1.,.44,.115),facade.g);
    vec3 color=surface*facade.r*bounce+light*facade.b*lit;
    if(loftWeather>1.5) {
      vec4 above=texture2D(loftCity,uv+vec2(.0,.004));
      float snow=max(facade.a-above.a,facade.r-above.r-.19);
      color+=max(.0,snow)*loftSky*.91;
    }
    color=mix(color,loftSky*.78+loftTint*.05*loftDay,haze);
    return mix(behind,color,facade.a);
  }

  vec3 citySky(vec3 ray, vec2 metre, vec2 slope) {
    float low=1.-smoothstep(-.075,.59,ray.y);
    float overcast=step(.5,loftWeather);
    float solar=max(0.,dot(ray,loftSun));
    float glow=pow(solar,9.);
    vec3 color=loftSky*(.46+low*.66)+loftTint*low*(.006+.17*loftDay);
    vec2 wind=vec2(.008,-.002)*loftClock;
    vec2 p=ray.xz*(1.72/max(.13,ray.y+.21))+wind;
    float clouds=mist(p)*.64+mist(p*2.7)*.23+mist(p*8.6+wind)*.13;
    float density=smoothstep(.42-.17*overcast,.73,clouds)*smoothstep(.0,.18,ray.y);
    vec3 vapour=mix(loftSky*(.43+.4*glow),loftTint*(1.18+glow*.34),loftDay*(1.-.68*overcast));
    color=mix(color,vapour,.77*density);
    color+=loftTint*(glow*.57+pow(solar,220.)*2.8+pow(solar,4900.)*9.)*loftBeam*(1.-density*.56);

    // Distant roofs pick up haze. Lit interiors stay warm while sunset
    // and cloud cover cool the masonry. All three layers share one sky.
    vec3 bounce=loftSky*vec3(.27,.38,.50)+loftTint*(.039+.31*loftDay)
        +vec3(.024,.043,.063)+vec3(.055,.078,.096)*loftDay;
    float lit=.058+1.15*(1.-smoothstep(.12,.98,loftDay));
    float district=dot(loftNormal,vec3(-7.,0.,29.))+7.;
    metre.x+=district;
    color=street(color,(metre+85.*slope)*.75+vec2(19.,-3.5),.64+.22*overcast,bounce,lit);
    color=street(color,(metre+43.*slope)*.87+vec2(66.,-.6),.33+.29*overcast,bounce,lit);

    // Fold the nearest strip onto the ground at -14.4 m. Sampling the
    // intersection, not a clamped bottom row, keeps motion in perspective.
    float depth=min(19.,(metre.y+14.4)/max(.1,-slope.y));
    vec2 nearCity=metre+19.*slope+vec2(7.,3.4);
    if(depth<19.) nearCity=vec2(metre.x+depth*slope.x+7.,-11.+.25*(depth-19.));
    color=street(color,nearCity,.062+.19*overcast,bounce,lit);
    return color;
  }
`
