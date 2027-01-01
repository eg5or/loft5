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
  uniform sampler2D loftField, loftDetail, loftMirror, loftPatina;
  uniform vec3 loftSun, loftSky, loftTint, loftReturn;
  uniform vec4 loftRoom, loftFinish, loftWindow, loftInward, loftWear;
  uniform mat4 loftProjection;
  uniform float loftBeam,loftScale,loftCeiling;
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
    // Keep the grain and its normal perturbation aligned with the boards,
    // including the underside of a header running along the Z axis.
    if (loftWear.w != 0. && (n.y >= max(n.x,n.z) ? loftWear.w < 0. : loftOffset.y < abs(loftWear.w))) {
      vec3 swapAxis = horizontal;
      horizontal = vertical;
      vertical = swapAxis;
    }
    vec3 local = loftFinish.w > .5 ? loftPoint : loftOffset;
    vec2 uv = vec2(dot(local,horizontal),dot(local,vertical)) / loftFinish.x;
    bool blade = loftFinish.w == -1. && loftOffset.x >= 2.;
    if (loftFinish.w == -1.) uv = blade ? loftOffset.xz-vec2(2.,0.) : loftOffset.xy*0.52;
    vec4 detail = texture2D(loftDetail,uv);
    // A second, non-aligned physical period breaks up repeats. Grain follows
    // the same axes as the relief. The mask is shared by all material families.
    vec2 metres = blade ? vec2(loftOffset.y,loftOffset.z) : uv * loftFinish.x;
    vec4 rubbed = texture2D(loftPatina, metres * vec2(.581,.627) + (blade ? .0 : .13*dot(local,n)));
    float timber = loftWear.z;
    float clouds = rubbed.r-.5;
    float fibre = (rubbed.g-.5) * timber;
    float wear = loftWear.x;
    float edge = 1.-max(max(n.x,n.y),n.z);
    float polish = (rubbed.b-.5) * (.135+.27*wear) - edge*wear*.34;
    float scars = rubbed.a * (.13*timber + wear*.86);
    diffuseColor.rgb *= detail.r * 1.2 * (1. + clouds*.19 + fibre*.26 + scars*.28);
    diffuseColor.rgb *= vec3(1.+.041*clouds,1.,1.-.068*clouds);
    roughnessFactor = clamp(detail.g + loftWear.y + polish + scars*.23,.04,1.);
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
    vec3 toward=loftWindow.xyz-loftPoint;
    vec3 incoming=toward*inversesqrt(max(.01,dot(toward,toward)));
    float skySide=clamp(dot(loftN,incoming),-1.,1.);
    float directional=loftWindow.w>0.? .63+.64*skySide:1.;
    vec3 daylight=mix(loftSky,loftTint*dot(loftSky,vec3(.2126,.7152,.0722)),.11);
    vec3 skyFill = daylight * field.g * loftScale;
    // Keep an upward skylight gradient even near a wide opening. Fold soft
    // contact into the existing field where walls meet the ceiling and floor.
    float heightFalloff = .64 + .36 * smoothstep(.0,1.45,loftPoint.y);
    float edges = smoothstep(0.,.32,min(loftPoint.y,loftCeiling-loftPoint.y));
    float cove = mix(.72,1.,edges+abs(loftN.y)*(1.-edges));
    vec3 bounce = (.051*daylight*loftScale + .86 * skyFill * max(0.,directional))*heightFalloff
      + vec3(1.,.51,.21) * field.b * (.21 + .11 * heightFalloff);
    reflectedLight.indirectDiffuse *= (.54 + .46 * field.a) * cove;
    reflectedLight.indirectDiffuse += material.diffuseColor * bounce * loftReturn * cove;
    reflectedLight.indirectSpecular += material.specularColor * bounce * .65;
    float grazing = 1. - saturate(dot(geometryViewDir,normal));
    float edgeLight = grazing * grazing;
    if (loftFinish.w == -2.) {
      // Soft fibre sheen on silhouettes. Use only incident light.
      reflectedLight.indirectSpecular += sqrt(material.diffuseColor) * (.28*skyFill + .09*bounce) * edgeLight;
    } else if (loftFinish.w == -1.) {
      reflectedLight.indirectDiffuse += sqrt(material.diffuseColor) * skyFill *
        vec3(.38,.47,.16) * (.26+.74*max(-skySide,0.));
    } else if (loftWindow.w > 0. && loftFinish.w == 0. && roughnessFactor < .71) {
      // Reflect the window as a finite area emitter, with a spread that grows
      // with distance and roughness. No cubemap, depth lookup or extra camera.
      vec3 ray = transformNormalByInverseViewMatrix(reflect(-geometryViewDir,normal),viewMatrix);
      float cosine = -dot(ray,loftInward.xyz);
      float reach = -dot(toward,loftInward.xyz);
      vec3 miss = ray * reach - toward * cosine;
      vec2 error = vec2(dot(miss.xz,vec2(loftInward.z,-loftInward.x)),miss.y);
      vec2 box = vec2(loftWindow.w,loftInward.w)*cosine - abs(error);
      float blur = .019 + roughnessFactor*roughnessFactor * (1.3*reach+.28);
      float pane = smoothstep(-blur,blur,min(box.x,box.y)) * smoothstep(.0,.18,cosine)
        * (1.-smoothstep(.24,.71,roughnessFactor)) * step(.0,reach);
      // The glossiest objects resolve the vertical glazing bars.
      float cellWidth = 2.*loftWindow.w/max(1.,floor(2.*loftWindow.w/.90+.5));
      float u = error.x/max(.03,cosine)+loftWindow.w;
      float bar = abs(fract(u/cellWidth+.5)-.5)*cellWidth;
      pane *= 1.-.82*(1.-smoothstep(.0,.034+blur,bar))*(1.-smoothstep(.03,.24,blur));
      vec3 f = mix(material.specularColor,vec3(.82),edgeLight*edgeLight);
      reflectedLight.indirectSpecular += f * daylight * (3.15 * pane * field.a);
    }
  }
  if (loftReflection && loftFinish.w > .5 && loftN.y > .72 && cameraPosition.y > 0.) {
    vec4 projected = loftProjection * vec4(loftPoint,1.);
    vec2 mirrorUV = projected.xy / max(.001,projected.w) * .5 + .5;
    float gloss = 1. - roughnessFactor;
    float lod = .19 + 6. * roughnessFactor * roughnessFactor;
    // Perturb the reflected image with the actual board slope. Bound
    // displacement in UV space for stable motion at grazing angles.
    vec2 ripple = (normal - mat3(viewMatrix)*loftN).xy * (.018*gloss);
    vec3 reflection = textureLod(loftMirror,mirrorUV+ripple,lod).rgb;
    float fresnel = .063 + .36 * pow(1. - clamp(dot(geometryViewDir,normal),0.,1.),4.);
    vec2 inset=min(mirrorUV,1.-mirrorUV);
    fresnel *= smoothstep(.0,.027,min(inset.x,inset.y))*smoothstep(.0,.045,projected.w)*mix(.7,1.,field.a);
    reflectedLight.indirectSpecular += reflection * fresnel * gloss;
  }
  if (loftContacts) {
    float occlusion = mix(field.r,1.,smoothstep(.0,.21,loftPoint.y));
    reflectedLight.directDiffuse *= occlusion;
    reflectedLight.directSpecular *= occlusion;
    reflectedLight.indirectDiffuse *= occlusion;
    reflectedLight.indirectSpecular *= occlusion;
  }
  #ifdef USE_COLOR
    if (loftFinish.w < -2.5) {
      // The bulb is inside this two-sided shade. Limit self-illumination
      // and use the actual pleats for the transmitted-light falloff.
      reflectedLight.directDiffuse *= .21;
      reflectedLight.directSpecular *= .08;
      totalEmissiveRadiance *= vColor.rgb;
    }
  #endif
  totalEmissiveRadiance += loftScatter(loftPoint) * loftTint;
`

export function prepareSurface(
  material: T.MeshStandardMaterial,
  kind: Finish,
  floor: boolean,
  uniforms: Record<string, T.IUniform>,
) {
  const [pitch, , metal, slope] = finishes[kind]
  const spec = material.userData.finish
  // w identifies mutually exclusive responses, avoiding shader permutations.
  const response = material.userData.pleated
    ? -3
    : floor
      ? 1
      : kind === 'leaf'
        ? -1
        : kind === 'fabric' || kind === 'boucle'
          ? -2
          : 0
  const finish = new T.Vector4(spec?.period ?? pitch, slope, spec?.metalness ?? metal, response)
  const wear = new T.Vector4(
    spec?.wear ?? 0,
    spec ? spec.roughness - finishes[kind][1] : 0,
    kind === 'wood' || kind === 'floor' ? 1 : 0,
    material.userData.grainHeight ?? 0,
  )
  material.customProgramCacheKey = () => 'loft5/surface'
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { loftFinish: { value: finish }, loftWear: { value: wear } })
    shader.vertexShader =
      'varying vec3 loftPoint, loftOffset; uniform vec4 loftFinish;\n' +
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
        if(loftFinish.w == -1.) loftOffset = vec3(uv.x,loftOffset.y,uv.y);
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
