import * as T from 'three'
import { finishes, type Finish } from './effects-bake.js'

// The standard Three BRDF, dress textures, user colours, instancing and shadow
// taps remain intact. Filter point sources in view space before the direct BRDF.
const direct = T.ShaderChunk.lights_fragment_begin
  .replace(
    'getPointLightInfo( pointLight, geometryPosition, directLight );',
    `
    getPointLightInfo( pointLight, geometryPosition, directLight );
    directLight.color *= loftLocalLight(pointLight.position);
  `,
  )
  .replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `
    getDirectionalLightInfo( directionalLight, directLight );
    directLight.color *= loftAperture;
  `,
  )

const common = `
  varying vec3 loftPoint, loftOffset;
  uniform sampler2D loftField, loftDetail, loftMirror;
  uniform vec3 loftSun, loftSky, loftTint, loftReturn;
  uniform vec4 loftRoom, loftFinish, loftWindow, loftInward;
  uniform mat4 loftProjection;
  uniform float loftBeam;
  uniform bool loftIndirect, loftContacts, loftPBR, loftVolume, loftReflection;

  float loftLocalLight(vec3 positionInView) {
    vec3 p = cameraPosition + (vec4(positionInView,0.) * viewMatrix).xyz;
    vec2 uv = (p.xz - loftRoom.xy) / loftRoom.zw;
    return all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.))) ? 1. : 0.;
  }

  // Transform a beam into a rectangular prism by shearing along sunlight.
  vec3 loftShaft(vec3 p) {
    vec3 d = p - loftWindow.xyz;
    vec3 tangent = vec3(loftInward.z,0.,-loftInward.x);
    float reach = dot(d,loftInward.xyz);
    vec3 onGlass = d + loftSun * (reach / max(.035,-dot(loftSun,loftInward.xyz)));
    return vec3(dot(onGlass,tangent),onGlass.y,reach);
  }

  float loftDaylight(vec3 p) {
    if (loftWindow.w <= 0.) return .21;
    float cosine = -dot(loftSun,loftInward.xyz);
    if (cosine <= .02) return 0.;
    vec3 local = loftShaft(p);
    vec2 edge = vec2(loftWindow.w,loftInward.w) - abs(local.xy);
    float blur = .019 + max(0.,local.z) * .026;
    float aperture = smoothstep(-blur,blur,min(edge.x,edge.y));
    float bars = max(1.,floor(2. * loftWindow.w / .90 + .5));
    float cell = 2. * loftWindow.w / bars;
    float seam = abs(fract((local.x + loftWindow.w) / cell + .5) - .5) * cell;
    float shade = min(seam,abs(local.y - .38 * loftInward.w));
    return aperture * (1. - sqrt(.019 / blur) * (1. - smoothstep(.001,.018 + blur,shade))) *
      smoothstep(.02,.17,cosine) * step(.005,local.z);
  }

  // Integrate the visible length of the shaft analytically. The opaque surface
  // is the ray endpoint, so furnishings occlude the light in front of the viewer.
  float loftScatter(vec3 p) {
    if (!loftVolume || loftWindow.w <= 0. || loftBeam <= 0.) return 0.;
    float cosine = -dot(loftSun,loftInward.xyz);
    if (cosine <= .025 || cameraPosition.y < .0) return 0.;
    vec3 origin = loftShaft(cameraPosition);
    vec3 endPoint = loftShaft(p);
    vec3 ray = endPoint - origin;
    vec3 inv = mix(vec3(-1.),vec3(1.),step(vec3(0.),ray)) / max(abs(ray),vec3(.0001));
    float depth = min(5.2,dot(abs(loftInward.xz),loftRoom.zw));
    vec3 halfSize = vec3(loftWindow.w,loftInward.w,depth);
    vec3 low = (vec3(-halfSize.xy,0.) - origin) * inv;
    vec3 high = (halfSize - origin) * inv;
    vec3 enter = min(low,high), leave = max(low,high);
    float begin = max(0.,max(enter.x,max(enter.y,enter.z)));
    float finish = min(1.,min(leave.x,min(leave.y,leave.z)));
    float path = max(0.,finish - begin) * length(p - cameraPosition);
    return (1. - exp(-.028 * path)) * loftBeam * smoothstep(.02,.31,cosine);
  }
`

const relief = `
  vec3 loftN = transformNormalByInverseViewMatrix(normal,viewMatrix);
  if (loftPBR) {
    // Surface coordinates are in metres and follow the instance translation.
    // Dominant-axis projection avoids stretching a board over a long narrow face.
    vec3 n = abs(loftN);
    vec3 horizontal = n.x > max(n.y,n.z) ? vec3(0.,0.,1.) : vec3(1.,0.,0.);
    vec3 vertical = n.y >= max(n.x,n.z) ? vec3(0.,0.,1.) : vec3(0.,1.,0.);
    vec3 local = loftFinish.w > .5 ? loftPoint : loftOffset;
    vec2 uv = vec2(dot(local,horizontal),dot(local,vertical)) / loftFinish.x;
    vec4 detail = texture2D(loftDetail,uv);
    diffuseColor.rgb *= detail.r * 1.2;
    roughnessFactor = detail.g;
    metalnessFactor = max(metalnessFactor,loftFinish.z);
    vec2 slope = (detail.ba * 2. - 1.) * loftFinish.y;
    normal = normalize(normal + mat3(viewMatrix) * (slope.x * horizontal + slope.y * vertical));
  }
  float loftAperture = loftDaylight(loftPoint);
`

const indirect = `
  vec2 zoneUV = clamp((loftPoint.xz - loftRoom.xy) / loftRoom.zw,0.,1.);
  vec4 field = texture2D(loftField,zoneUV);
  if (loftIndirect) {
    vec3 bounce = loftSky * (.09 + .65 * field.g) + vec3(1.,.51,.19) * field.b * .43;
    reflectedLight.indirectDiffuse *= .72 + .28 * field.a;
    reflectedLight.indirectDiffuse += material.diffuseColor * bounce * loftReturn;
    reflectedLight.indirectSpecular += material.specularColor * bounce * .61;
  }
  if (loftReflection && loftFinish.w > .5 && loftN.y > .72 && cameraPosition.y > 0.) {
    vec4 projected = loftProjection * vec4(loftPoint,1.);
    vec2 mirrorUV = projected.xy / max(.001,projected.w) * .5 + .5;
    float gloss = 1. - roughnessFactor;
    float lod = .19 + 6. * roughnessFactor * roughnessFactor;
    vec3 reflection = textureLod(loftMirror,mirrorUV,lod).rgb;
    float fresnel = .052 + .38 * pow(1. - clamp(dot(geometryViewDir,normal),0.,1.),4.);
    reflectedLight.indirectSpecular += reflection * fresnel * gloss;
  }
  if (loftContacts) {
    float occlusion = mix(field.r,1.,smoothstep(.0,.21,loftPoint.y));
    reflectedLight.directDiffuse *= occlusion;
    reflectedLight.directSpecular *= occlusion;
    reflectedLight.indirectDiffuse *= occlusion;
    reflectedLight.indirectSpecular *= occlusion;
  }
  totalEmissiveRadiance += loftScatter(loftPoint) * loftTint;
`

export function prepareSurface(
  material: T.MeshStandardMaterial,
  kind: Finish,
  floor: boolean,
  uniforms: Record<string, T.IUniform>,
) {
  const [pitch, , metal, slope] = finishes[kind]
  const finish = new T.Vector4(pitch, slope, metal, floor ? 1 : 0)
  material.customProgramCacheKey = () => 'loft5/surface'
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { loftFinish: { value: finish } })
    shader.vertexShader =
      'varying vec3 loftPoint, loftOffset;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
        #include <project_vertex>
        mat4 itemMatrix = modelMatrix;
        #ifdef USE_INSTANCING
          itemMatrix *= instanceMatrix;
        #endif
        loftOffset = mat3(itemMatrix) * transformed;
        loftPoint = loftOffset + itemMatrix[3].xyz;
      `,
      )
    shader.fragmentShader =
      common +
      shader.fragmentShader
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + relief)
        .replace('#include <lights_fragment_begin>', direct)
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + indirect)
  }
}
