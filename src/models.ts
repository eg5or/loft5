import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Prop } from './types.js'
import { imprint, propAtlas, type Print } from './prop-detail.js'
export { propAtlas }

// A camera can have dozens of fixed parts but moves as one rigid body.
// Bake their local transforms and pigment, retaining separate BRDFs for
// satin surfaces and polished details. Device screens are mounted afterwards.
function bindParts(group: T.Group, atlas?: T.Texture) {
  const finishes = new Map<number, T.BufferGeometry[]>()
  for (const piece of group.children as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]) {
    const { geometry, material } = piece
    const { color, metalness } = material
    piece.updateMatrix()
    // Retain shared vertices on turned parts. Printed bevels include UV
    // seams and keep the original face order for the label projections.
    const part = geometry
    if (!part.index) part.setIndex(Array.from({ length: part.attributes.position.count }, (_, i) => i))
    if (atlas && !material.map) part.attributes.uv.array.fill(0)
    part.applyMatrix4(piece.matrix)
    const rgb = new Float32Array(part.attributes.position.count * 3)
    for (let i = 0; i < rgb.length; i += 3) color.toArray(rgb, i)
    part.setAttribute('color', new T.BufferAttribute(rgb, 3))
    if (!finishes.has(metalness)) finishes.set(metalness, [])
    finishes.get(metalness)!.push(part)
    material.dispose()
  }
  group.clear()
  for (const [metalness, parts] of finishes) {
    const material = new T.MeshStandardMaterial({
      map: atlas ?? null,
      vertexColors: true,
      metalness,
      roughness: metalness ? 0.28 : 0.61,
    })
    group.add(new T.Mesh(mergeGeometries(parts), material))
    for (const part of parts) part.dispose()
  }
}

/** One local frame for the grip solver, the collider and the rendered prop. */
export function makeProp(spec: Prop, atlas?: T.Texture) {
  const g = new T.Group()
  g.userData.loftId = spec.id
  const [w, h, d] = spec.size
  const metal = '#cd9c51',
    alloy = '#c9c4b8',
    glass = '#254761',
    ink = '#262728',
    paper = '#e9d8b8'
  function print(mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>, name: Print, radius?: number) {
    if (!atlas) return
    imprint(mesh.geometry, name, radius)
    mesh.material.map = atlas
  }
  function add(geo: T.BufferGeometry, x: number, y: number, z: number, color: string, shiny = false) {
    const m = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({ color, roughness: shiny ? 0.25 : 0.63, metalness: shiny ? 0.52 : 0 }),
    )
    m.position.set(x, y, z)
    g.add(m)
    return m
  }
  function box(
    x: number,
    y: number,
    z: number,
    a: number,
    b: number,
    c: number,
    color: string,
    round = 0.003,
  ) {
    return add(
      round === 0
        ? new T.BoxGeometry(a, b, c)
        : new RoundedBoxGeometry(a, b, c, 1, Math.min(round, a * 0.4, b * 0.4, c * 0.4)),
      x,
      y,
      z,
      color,
      color === metal || color === alloy || color === glass,
    )
  }
  function cylinder(x: number, y: number, z: number, r: number, len: number, color: string, axisZ = false) {
    const mesh = add(new T.CylinderGeometry(r, r, len, r < 0.008 ? 12 : 32), x, y, z, color, true)
    if (axisZ) mesh.rotation.x = Math.PI / 2
    return mesh
  }
  if (spec.kind === 'bottle') {
    const points = [
      [0, -0.5],
      [0.4, -0.5],
      [0.485, -0.477],
      [0.5, -0.415],
      [0.5, 0.116],
      [0.474, 0.174],
      [0.263, 0.239],
      [0.193, 0.29],
      [0.19, 0.44],
      [0, 0.44],
    ]
    const body = add(
      new T.LatheGeometry(
        points.map(([r, y]) => new T.Vector2(w * r, y * h)),
        40,
      ),
      0,
      0,
      0,
      spec.color ?? '#395442',
      true,
    )
    body.scale.z = d / w
    for (const [y, r, len, c] of [
      [0.45, 0.232, 0.1, metal],
      [-0.17, 0.504, 0.372, paper],
      [-0.27, 0.506, 0.052, '#743821'],
      [-0.02, 0.505, 0.01, metal],
    ] as const) {
      const band = cylinder(0, y * h, 0, w * r, len * h, c)
      band.scale.z = d / w
      if (c === paper) {
        band.material.roughness = 0.71
        band.material.metalness = 0
        // Put the joint at the side of the bottle, clear of the seal.
        band.geometry.rotateY(Math.PI / 2)
        print(band, 'label')
      } else if (y > 0) print(band, 'knurl')
    }
    print(cylinder(0, -h * 0.126, d * 0.502, w * 0.202, 0.0015, metal, true), 'seal')
  } else if (spec.kind === 'mug') {
    const c = spec.color ?? '#b05933',
      cx = -w * 0.14
    const bowl = add(
      new T.LatheGeometry(
        [
          [0, -0.5],
          [0.38, -0.5],
          [0.46, -0.44],
          [0.5, 0.47],
          [0.48, 0.5],
          [0.445, 0.5],
          [0.45, 0.46],
          [0.414, -0.395],
          [0, -0.396],
        ].map(([r, y]) => new T.Vector2(r * d, y * h)),
        40,
      ),
      cx,
      0,
      0,
      c,
    )
    bowl.scale.x = (w * 0.72) / d
    bowl.material.roughness = 0.25
    print(bowl, 'glaze')
    const handle = add(new T.TorusGeometry(1, 0.245, 10, 30, Math.PI), w * 0.2, 0, 0, c)
    handle.scale.set(w * 0.236, h * 0.282, 0.026)
    handle.rotation.z = -Math.PI / 2
    handle.material.roughness = 0.28
    print(handle, 'handle')
    cylinder(cx, h * 0.32, 0, d * 0.423, h * 0.025, '#3f2112').scale.x = (w * 0.72) / d
    // Fired rim and a foot ring. Keep the disk at index 2 for the liquid solver.
    for (const [y, radius, color] of [
      [0.487, 0.469, '#ffe8bf'],
      [-0.355, 0.468, '#e1bf8c'],
    ] as const) {
      const ring = add(new T.TorusGeometry(radius * d, 0.017 * d, 6, 40), cx, h * y, 0, color)
      ring.rotation.x = Math.PI / 2
      ring.scale.x = bowl.scale.x
    }
  } else if (spec.kind === 'book') {
    const c = spec.color ?? '#225058'
    print(box(0, 0, 0, w * 0.966, h * 0.82, d * 0.966, paper), 'leaves')
    box(0, -h * 0.455, 0, w, h * 0.09, d, c)
    print(box(0, h * 0.455, 0, w, h * 0.09, d, c), 'cover')
    print(box(-w * 0.474, 0, 0, w * 0.052, h, d, c), 'spine')
    for (const z of [-0.36, -0.216, 0.28])
      box(0.02 * w, h * 0.5, z * d, w * (z < -0.3 ? 0.64 : 0.42), 0.001, d * 0.013, metal)
    add(new T.TorusGeometry(w * 0.18, 0.0012, 6, 40), 0, h * 0.5, 0, metal, true).rotation.x = Math.PI * 0.5
    // Debossed frame, orbit marks and a contrasting binding tape.
    for (const sign of [-1, 1]) {
      box(sign * 0.436 * w, h * 0.5, 0, 0.005 * w, 0.0005, d * 0.91, metal, 0)
      box(0, h * 0.5, sign * 0.453 * d, 0.874 * w, 0.0005, 0.004 * d, metal, 0)
    }
    for (let i = 0; i < 5; i++) {
      const ellipse = add(new T.TorusGeometry(w * 0.175, 0.00053, 4, 36), 0, h * 0.5, 0, metal, true)
      ellipse.rotation.set(Math.PI / 2, (i * Math.PI) / 5, 0, 'YXZ')
      ellipse.scale.x = 0.54
    }
    for (const y of [-0.29, -0.19, 0.25, 0.32])
      box(0.012 * w, y * h, 0.483 * d, 0.934 * w, 0.014 * h, 0.002 * d, '#af885a', 0)
    box(-0.411 * w, h * 0.5, 0, 0.009 * w, 0.00046, d, '#342824', 0)
    bindParts(g, atlas)
  } else if (spec.kind === 'camera') {
    // The top plate steps down around the finder. Keep the LCD under
    // cameraScreen() and centre the lens within the existing grip envelope.
    const shell = spec.color ?? ink,
      r = Math.min(w * 0.249, h * 0.388)
    print(box(0, -0.093 * h, 0.249 * d, w, 0.79 * h, 0.49 * d, shell, 0.008), 'leather')
    box(0, -0.469 * h, 0.249 * d, 0.99 * w, 0.062 * h, 0.49 * d, alloy, 0.0025)
    print(box(0.391 * w, -0.08 * h, 0.092 * d, 0.215 * w, 0.73 * h, 0.32 * d, ink, 0.012), 'leather')
    box(0, 0.29 * h, 0.248 * d, 0.992 * w, 0.139 * h, 0.49 * d, alloy, 0.004)
    print(box(0, 0.317 * h, 0.252 * d, 0.34 * w, 0.316 * h, 0.446 * d, ink, 0.006), 'plate')
    box(0, 0.46 * h, 0.25 * d, 0.3 * w, 0.063 * h, 0.38 * d, alloy)
    box(0, 0.48 * h, 0.253 * d, 0.127 * w, 0.04 * h, 0.2 * d, ink)
    box(0, 0.317 * h, 0.469 * d, 0.231 * w, 0.217 * h, 0.078 * d, '#141311', 0.004)
    box(0, 0.321 * h, 0.507 * d, 0.163 * w, 0.145 * h, 0.022 * d, glass, 0.001)
    for (const sign of [-1, 1]) {
      const x = sign * 0.334 * w
      print(cylinder(x, h * 0.385, d * 0.249, w * 0.083, h * 0.089, ink), 'knurl')
      cylinder(x, h * 0.426, d * 0.249, w * 0.081, h * 0.018, alloy)
      print(cylinder(x, h * 0.438, d * 0.249, w * 0.062, h * 0.01, ink), sign > 0 ? 'shutter' : 'aperture')
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8
        const stripe = box(
          x + 0.071 * w * Math.sin(a),
          h * 0.439,
          d * 0.249 + 0.071 * w * Math.cos(a),
          w * 0.004,
          h * 0.008,
          w * 0.014,
          i === 0 ? '#ab2b15' : ink,
          0,
        )
        stripe.rotation.y = a
      }
      cylinder(sign * w * 0.437, 0.132 * h, 0.501 * d, 0.012 * w, 0.018 * d, alloy, true)
    }
    cylinder(0.417 * w, 0.361 * h, 0.078 * d, 0.04 * w, 0.052 * h, ink)
    cylinder(0.417 * w, 0.393 * h, 0.078 * d, 0.031 * w, 0.022 * h, '#b13220')
    box(0, -0.07 * h, 0.505 * d, 0.64 * w, 0.57 * h, 0.003, '#142d35')
    const cy = -0.049 * h
    for (const [start, end, rad, color] of [
      [0, 0.064, 1, alloy],
      [0.064, 0.097, 0.96, ink],
      [0.097, 0.12, 0.92, metal],
      [0.12, 0.178, 0.951, ink],
      [0.178, 0.205, 0.937, alloy],
      [0.205, 0.388, 1, ink],
      [0.388, 0.412, 0.95, metal],
      [0.412, 0.478, 0.988, '#34302b'],
      [0.478, 0.492, 0.98, ink],
    ] as const) {
      const ring = cylinder(0, cy, -d * (start + end) * 0.5, r * rad, d * (end - start), color, true)
      if (start === 0.12) print(ring, 'scale')
      if (start === 0.412) print(ring, 'knurl')
      if (start === 0.478) print(ring, 'lens', 0.98 * r)
    }
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24
      const rib = box(
        Math.sin(a) * r,
        cy + Math.cos(a) * r,
        -d * 0.295,
        0.046 * r,
        0.031 * r,
        0.169 * d,
        '#484544',
        0,
      )
      rib.rotation.z = -a
    }
    for (const [z, rad, depth, color] of [
      [0.493, 0.813, 0.005, '#14212a'],
      [0.496, 0.683, 0.003, glass],
      [0.498, 0.461, 0.002, '#10202a'],
      [0.4995, 0.245, 0.001, '#090d13'],
    ] as const)
      print(cylinder(0, cy, -z * d, rad * r, depth * d, color, true), 'lens', 0.98 * r)
    for (let j = 0; j < 3; j++) {
      const key = cylinder(
        0.397 * w,
        (0.111 - 0.181 * j) * h,
        0.498 * d,
        (j === 1 ? 0.044 : 0.025) * w,
        d * 0.022,
        j === 1 ? alloy : ink,
        true,
      )
      if (j !== 1) print(key, j ? 'menu' : 'play')
    }
    print(cylinder(0.397 * w, -0.07 * h, 0.511 * d, 0.029 * w, 0.011 * d, ink, true), 'select')
    cylinder(-0.391 * w, -0.015 * h, 0.497 * d, 0.017 * w, 0.019 * d, '#ae2916', true)
    bindParts(g, atlas)
  } else {
    box(0, 0, 0, w * 0.971, h * 0.961, d * 0.969, spec.color ?? '#93643c', 0.007)
    for (const i of [-1, 1]) {
      box(0, i * h * 0.446, 0, w, h * 0.108, d, '#533729')
      for (const j of [-1, 1]) box(i * w * 0.462, 0, j * d * 0.467, w * 0.076, h, d * 0.066, '#674127')
      box(0, h * 0.159, i * d * 0.487, w * 0.31, h * 0.091, d * 0.026, '#37261d')
    }
  }
  // Mobile objects change rooms. Use the existing hemisphere irradiance
  // for their satin edge and ceiling bounce, never a stale room lightmap.
  for (const mesh of g.children as T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]) {
    const m = mesh.material
    m.customProgramCacheKey = () => 'loft5/portable'
    m.onBeforeCompile = (shader) => {
      // Atlas alpha describes ink coverage, independent of material opacity.
      // Composite after vertex tint so light lettering survives on dark cloth.
      if (m.map)
        shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', '').replace(
          '#include <color_fragment>',
          `#include <color_fragment>
             vec4 ink = texture2D(map, vMapUv);
             diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb, ink.a);`,
        )
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <aomap_fragment>',
        `
        #include <aomap_fragment>
        vec3 ray = transformNormalByInverseViewMatrix(reflect(-geometryViewDir,normal),viewMatrix);
        float sky = smoothstep(-.26,.9,ray.y);
        float rim = 1. - saturate(dot(geometryViewDir,normal));
        vec3 tint = mix(vec3(1.,.71,.47),vec3(.76,.88,1.),sky);
        reflectedLight.indirectSpecular += irradiance * tint * (.37+1.24*sky)
          * mix(material.specularColor,vec3(.61),rim*rim*rim) * (1.-.72*roughnessFactor);
      `,
      )
    }
  }
  return g
}
