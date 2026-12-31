import * as T from 'three'

/** One procedural facade strip per scene, sampled at three different depths.
 * R = value, G = brick/sandstone balance, B = lit window, A = skyline mask.
 * The strip is linear data. The shader lights it from the room's sky model.
 * All coordinates refer to the bottom left, 16 texels to the metre. */
export function cityAtlas(seed = 71) {
  const width = 2048,
    height = 512
  const pixels = new Uint8Array(width * height * 4)
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function rect(x: number, y: number, w: number, h: number, value: number, sand = 0.5, lamp = 0) {
    const x0 = Math.max(0, Math.floor(x)),
      y0 = Math.max(0, Math.floor(y))
    const x1 = Math.min(width, Math.floor(x + w)),
      y1 = Math.min(height, Math.floor(y + h))
    const r = Math.min(255, Math.round(value * 255)),
      g = Math.round(sand * 255),
      b = Math.round(lamp * 255)
    for (let j = y0; j < y1; j++)
      for (let i = x0; i < x1; i++) {
        const n = (j * width + i) * 4
        pixels[n] = r
        pixels[n + 1] = g
        pixels[n + 2] = b
        pixels[n + 3] = 255
      }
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
    wall(0, 0, 256, top, 1)
    wall(0, 0, 6, top, 0.49)
    wall(6, 0, 2, top, 1.1)
    wall(244, 0, 7, top, 0.63)
    wall(251, 0, 2, top, 1.16)
    // Setback roof, chimneys, terrace railing and the occasional copper turret.
    wall(0, top - 8, 256, 7, 0.38)
    wall(0, top - 3, 256, 3, 1.32)
    rect(origin + 2, top, 251, 3, 0.18)
    const roof = top + 3
    if (block % 3 === 0) {
      for (let y = 0; y < 19; y++) rect(origin + 3 + y, roof + y, 250 - 2 * y, 1, 0.17 + y * 0.006, 0.23)
      for (let x = 28; x < 236; x += 47) {
        wall(x, roof + 4, 16, 12, 0.76)
        rect(origin + x + 3, roof + 5, 10, 9, 0.094)
        wall(x - 2, roof + 16, 20, 2, 1.39)
      }
    } else {
      for (let x = 8; x < 250; x += 14) rect(origin + x, roof, 1, 7, 0.1)
      rect(origin + 8, roof + 6, 239, 1, 0.09)
      wall(75, roof, 89, 13, 0.63)
      wall(75, roof, 18, 13, 0.38)
      wall(73, roof + 13, 94, 2, 0.8)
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
    if (block === 1 || block === 6) {
      const x = origin + 122
      rect(x - 32, roof, 64, 43, 0.43, 0.65)
      rect(x - 31, roof, 12, 43, 0.26, 0.56)
      for (let k = -2; k <= 2; k++) rect(x + k * 10 - 3, roof + 7, 6, 26, 0.08, 0.28, 0.36)
      rect(x - 35, roof + 40, 70, 4, 0.65)
      for (let i = 0; i < 38; i++) {
        const d = Math.round(32 * Math.sqrt(1 - (i / 38) ** 2))
        rect(x - d, roof + 44 + i, 2 * d, 1, 0.129, 0.15)
        rect(x, roof + 44 + i, d * 0.69, 1, 0.219, 0.24)
      }
      rect(x - 1, roof + 81, 2, 26, 0.12)
      rect(x - 2, roof + 101, 4, 4, 0.66, 0.91, 0.65)
    }
    for (let y = top - 53, level = 0; y > -52; y -= 51, level++) {
      wall(0, y + 1, 254, 2, 0.73)
      wall(0, y + 3, 254, 1, 1.26)
      for (let i = 0; i < bays; i++) {
        const half = block % 2 ? 12 : 10,
          x = origin + 7 + Math.floor(column * (i + 0.5)) - half
        const pane = 0.045 + rand() * 0.115,
          glow = rand() < 0.33 ? 0.24 + rand() * 0.74 : 0
        rect(x - 3, y + 8, half * 2 + 5, 31, 0.7 * value, stone)
        rect(x - 1, y + 10, half * 2 + 2, 27, 0.089)
        rect(x + 1, y + 11, half * 2 - 2, 23, pane, 0.2, glow)
        rect(x + 1, y + 32, half * 2 - 2, 3, pane * 0.5, 0.2, glow * 0.52)
        if (rand() < 0.38) rect(x + 4, y + 11, half * 2 - 6, Math.floor(rand() * 17), 0.19, 0.47, glow * 0.52)
        rect(x + half - 1, y + 11, 2, 23, 0.06)
        rect(x + 1, y + 27, half * 2 - 2, 1, 0.06)
        rect(x - 3, y + 8, half * 2 + 6, 2, value * 1.35, stone)
        rect(x - 4, y + 39, half * 2 + 8, 2, value * 1.21, stone)
        if (i % 3 === 0 && (block + level) % 2 === 0) {
          for (let bar = -3; bar < half * 2 + 4; bar += 3) rect(x + bar, y + 7, 1, 12, 0.065)
          rect(x - 4, y + 18, half * 2 + 8, 1, 0.065)
          rect(x - 6, y + 5, half * 2 + 12, 3, 0.145)
        }
      }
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

  vec3 street(vec3 behind, vec2 metres, float haze) {
    vec2 uv=metres/vec2(128.,32.)+vec2(.0,.5);
    vec4 facade=texture2D(loftCity,uv);
    vec3 surface=mix(vec3(.64,.77,.94),vec3(1.,.61,.36),facade.g);
    vec3 bounce=loftSky*.38 + loftTint*(.029+.54*loftDay);
    float lit=1.-smoothstep(.06,.68,loftDay);
    vec3 color=surface*facade.r*bounce;
    color+=vec3(1.,.52,.17)*facade.b*(.09+1.16*lit);
    if(loftWeather>1.5) {
      float edge=texture2D(loftCity,uv+vec2(.0,.006)).a;
      color+=max(.0,facade.a-edge)*loftSky*.76;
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
    color=street(color,(metre+85.*slope)*.75+vec2(19.,-3.5),.65+.21*overcast);
    color=street(color,(metre+43.*slope)*.87+vec2(66.,-.6),.37+.27*overcast);
    color=street(color,metre+19.*slope+vec2(7.,3.4),.09+.18*overcast);
    return color;
  }
`
