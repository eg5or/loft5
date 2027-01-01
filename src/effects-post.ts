import type {roomDraw} from './portals.js'
import * as T from 'three'
import { contactFilter } from './atmosphere-contact.js'
import type { EffectSettings } from './effects.js'

/** One reflected view for the whole slab. Projective sampling stays locked to
 * world coordinates. Depth testing handles every leaf, opening and landing. */
export function mirrorView() {
  const view = new T.PerspectiveCamera()
  const direction = new T.Vector3(),
    corner = new T.Vector3()
  const normal = new T.Vector3(0, 1, 0)
  const plane = new T.Plane(),
    clip = new T.Vector4(),
    farPoint = new T.Vector4()
  const projection = new T.Matrix4()

  function aim(camera: T.PerspectiveCamera) {
    camera.updateMatrixWorld()
    const eye = camera.position
    if (eye.y <= 0.001) return false
    let visible = false
    for (const x of [-1, 1])
      for (const y of [-1, 1]) if (corner.set(x, y, 1).unproject(camera).y < 0) visible = true
    if (!visible) return false
    view.position.copy(eye).reflect(normal)
    view.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(normal)
    view.lookAt(camera.getWorldDirection(direction).reflect(normal).add(view.position))
    view.near = camera.near
    view.far = camera.far
    view.layers.mask = camera.layers.mask
    view.updateMatrixWorld()
    view.projectionMatrix.copy(camera.projectionMatrix)

    // Oblique near plane at the floor, retaining the positive half space.
    // Use the opposite frustum corner in view coordinates for the scale.
    plane.set(normal, -0.001).applyMatrix4(view.matrixWorldInverse)
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant)
    farPoint.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse)
    const extent = clip.dot(farPoint)
    if (extent <= 1e-5) return false
    clip.multiplyScalar(2 / extent)
    const m = view.projectionMatrix.elements
    m[2] = clip.x
    m[6] = clip.y
    m[10] = clip.z + 1
    m[14] = clip.w
    view.projectionMatrixInverse.copy(view.projectionMatrix).invert()
    projection.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse)
    return true
  }
  return { view, projection, aim }
}

const vertex = `
  varying vec2 coord;
  void main() {
    coord = uv;
    gl_Position = vec4(position.xy,0.,1.);
  }`

export function optics(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.PerspectiveCamera) {
  const type = renderer.extensions.has('EXT_color_buffer_float') ? T.HalfFloatType : T.UnsignedByteType
  const filter = T.LinearMipmapLinearFilter
  const mirror = mirrorView()
  const reflected = new T.WebGLRenderTarget(1, 1, { type, minFilter: filter, generateMipmaps: true })
  const image = new T.WebGLRenderTarget(1, 1, { type })
  image.depthTexture = new T.DepthTexture(1, 1, T.UnsignedIntType)
  const glow = new T.WebGLRenderTarget(1, 1, {
    type,
    depthBuffer: false,
    minFilter: filter,
    generateMipmaps: true,
  })
  let reading = new T.WebGLRenderTarget(1, 1, { type, depthBuffer: false })
  let write = reading.clone()
  const screen = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const size = new T.Vector2()
  const reflection = {
    loftMirror: { value: null as T.Texture | null },
    loftProjection: { value: mirror.projection },
  }
  const parameters = {
    frame: { value: image.texture },
    stepSize: { value: new T.Vector2() },
    gain: { value: null as T.Texture | null },
    halo: { value: null as T.Texture | null },
    resolveEdges: { value: true },
    loftDepth: { value: image.depthTexture },
    loftLens: { value: new T.Vector4() },
    loftCorners: { value: false },
    speed: { value: 1 },
    hasGain: { value: false },
    hasGlow: { value: false },
  }
  function shader(fragment: string) {
    return new T.ShaderMaterial({
      vertexShader: vertex,
      depthTest: false,
      depthWrite: false,
      uniforms: parameters,
      fragmentShader:
        `
        varying vec2 coord;
        uniform sampler2D frame, gain, halo;
        uniform vec2 stepSize;
        uniform float speed;
        uniform bool hasGain, hasGlow, resolveEdges;
        ` + fragment,
    })
  }
  // Estimate the geometric mean in linear space at fixed cost. Two single-pixel
  // targets keep temporal adaptation on the GPU with no synchronous readback.
  const meter = shader(`
    void main() {
      float average = 0.;
      for(int y=0;y<6;y++) for(int x=0;x<6;x++) {
        vec3 rgb = texture2D(frame,(vec2(x,y)+.5)/6.).rgb;
        float luma = dot(rgb,vec3(.2126,.7152,.0722));
        average += log2(clamp(luma,.018,2.4));
      }
      float desired = clamp(.20 / exp2(average/36.),.76,1.66);
      float previous = texture2D(gain,vec2(.5)).r * 2.;
      gl_FragColor = vec4(.5 * mix(previous,desired,speed),0.,0.,1.);
    }`)
  const threshold = shader(`
    vec3 bright(vec2 offset) {
      vec3 rgb = texture2D(frame,coord + stepSize * offset).rgb;
      float peak = max(rgb.r,max(rgb.g,rgb.b));
      return min(vec3(5.),rgb) * smoothstep(.57,1.24,peak);
    }
    void main() {
      vec3 color = bright(vec2(-1.,1.)) + bright(vec2(1.)) + bright(vec2(-1.)) + bright(vec2(1.,-1.));
      gl_FragColor = vec4(color * .25,1.);
    }`)
  const develop = shader(
    contactFilter +
      `
    void main() {
      vec3 rgb = texture2D(frame,coord).rgb;
      if (resolveEdges) {
        vec2 halfStep = .5 / vec2(textureSize(frame,0));
        vec3 a = texture2D(frame,coord + halfStep).rgb;
        vec3 b = texture2D(frame,coord - halfStep).rgb;
        vec3 c = texture2D(frame,coord + vec2(halfStep.x,-halfStep.y)).rgb;
        vec3 d = texture2D(frame,coord + vec2(-halfStep.x,halfStep.y)).rgb;
        vec3 difference = abs(a - b) + abs(c - d);
        float contrast = dot(difference, vec3(.2126,.7152,.0722));
        rgb = mix(rgb,(a+b+c+d)*.25,.33 * smoothstep(.08,.38,contrast));
      }
      if (loftCorners) rgb *= loftCreases();
      if (hasGlow) {
        vec3 bloom=.071 * textureLod(halo,coord,1.35).rgb + .055 * textureLod(halo,coord,2.87).rgb;
        rgb += bloom/(1.+.18*bloom);
      }
      if (hasGain) {
        vec2 radius = coord - .5;
        float falloff = 1. - .32 * dot(radius,radius);
        rgb *= 2. * texture2D(gain,vec2(.5)).r * falloff;
      }
      gl_FragColor = vec4(rgb,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  )

  const plane = new T.Mesh(new T.PlaneGeometry(2, 2), develop)
  plane.frustumCulled = false
  function pass(material: T.ShaderMaterial, target: T.WebGLRenderTarget | null) {
    plane.material = material
    renderer.setRenderTarget(target)
    renderer.render(plane, screen)
  }

  let metered = false
  // The oblique mirror clips at the floor. A wall between the virtual eye
  // and a reflected sample can be below this plane. Keep this pass unchanged.
  function main(visibility?:ReturnType<typeof roomDraw>){
    try{
      visibility?.begin(camera.position)
      renderer.render(scene,camera)
    }finally{
      visibility?.end()
    }
  }
  function render(dt:number,config:EffectSettings,floors:T.Mesh[],visibility?:ReturnType<typeof roomDraw>){
    const { quality, bloom, exposure, reflections } = config
    const saved = renderer.getRenderTarget()
    const auto = renderer.info.autoReset
    if (auto) renderer.info.reset()
    renderer.info.autoReset = false
    const { x: w, y: h } = renderer.getDrawingBufferSize(size)
    try {
      reflection.loftMirror.value = null
      if (reflections && floors.length && mirror.aim(camera)) {
        const limit = { high: 672, medium: 384, low: 192 }[quality]
        const scale = Math.min(0.5, limit / Math.max(1, w, h))
        reflected.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
        // Never sample the attachment being written. Hidden floors cannot be
        // reflected in each other, even across a doorway shared by two rooms.
        const hide = floors.filter((floor) => floor.visible)
        for (const floor of hide) floor.visible = false
        try {
          renderer.setRenderTarget(reflected)
          renderer.render(scene, mirror.view)
        } finally {
          for (const floor of hide) floor.visible = true
        }
        reflection.loftMirror.value = reflected.texture
      }
      metered &&= exposure
      if (!bloom && !exposure) {
        renderer.setRenderTarget(saved)
        main(visibility)
        return
      }
      image.setSize(Math.max(w, 1), Math.max(h, 1))
      renderer.setRenderTarget(image)
      main(visibility)
      if (exposure) {
        parameters.speed.value = metered ? 1 - Math.exp(-2.2 * dt) : 1
        parameters.gain.value = metered ? reading.texture : null
        pass(meter, write)
        ;[reading, write] = [write, reading]
        parameters.gain.value = reading.texture
        metered = true
      }
      if (bloom) {
        const ratio = { high: 4, medium: 6, low: 8 }[quality]
        glow.setSize(Math.max(1, Math.round(w / ratio)), Math.max(1, Math.round(h / ratio)))
        parameters.stepSize.value.set(0.25 / glow.width, 0.25 / glow.height)
        pass(threshold, glow)
        parameters.halo.value = glow.texture
      }
      const {
        near,
        far,
        projectionMatrix: { elements: m },
      } = camera
      parameters.loftLens.value.set((near * far) / (far - near), far / (far - near), m[0] * 0.5, m[5] * 0.5)
      parameters.loftCorners.value = config.contacts !== false && quality === 'high'
      parameters.resolveEdges.value = quality !== 'low'
      parameters.hasGain.value = exposure
      parameters.hasGlow.value = bloom
      pass(develop, saved)
    } finally {
      renderer.setRenderTarget(saved)
      renderer.info.autoReset = auto
    }
  }
  function dispose() {
    for (const target of [reading, write, image, glow, reflected]) target.dispose()
    for (const material of [meter, threshold, develop]) material.dispose()
    plane.geometry.dispose()
  }
  return { render, dispose, reflection }
}
