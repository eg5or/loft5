import * as T from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { compile } from '../src/world.ts'
import { buildScene, release, releaseLighting } from '../src/scene.ts'
import { devices } from '../src/devices.ts'
import { inside } from '../src/layout.ts'
import { bounds } from './studio-plan.mjs'
function sceneFor(plan) {
  const world = compile(structuredClone(plan)),
    { scene, props, animate } = buildScene(world)
  const system = devices(scene, world, props, () => {})
  const eye = new T.PerspectiveCamera()
  eye.position.set(plan.spawn.at[0], 1.6, plan.spawn.at[1])
  animate(0, eye)
  system.step(0, eye, true)
  return {
    scene,
    props,
    dispose() {
      system.dispose()
      release(scene)
    },
  }
}
export function illustrations(list) {
  const pictures = new Map()
  const objects = [],
    props = []
  list.forEach(({ size, asset, type, color, kind }, i) => {
    const base = { id: 'm' + i, size, at: [(i % 8) * 5, Math.floor(i / 8) * 5] }
    if (kind) props.push({ ...base, kind, color })
    else objects.push({ ...base, asset, type })
  })
  const {
    scene,
    dispose,
    props: models,
  } = sceneFor({
    props,
    version: 1,
    height: 4,
    units: 'm',
    rooms: [{ id: 'floor', at: [-3, -3], size: [44, 45] }],
    spawn: { at: [38, 38], yaw: 0 },
    doors: [],
    objects,
  })
  const stage = new T.Scene(),
    camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.01, 100)
  const sun = new T.DirectionalLight('#fff5e3', 2)
  sun.position.set(3, 5, 4)
  stage.add(new T.HemisphereLight('#fffdf8', '#d6c6af', 1.85), sun)
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true })
  renderer.setSize(230, 150, false)

  let i = 0
  function paint() {
    const mesh = models.get('m' + i) || scene.getObjectByName('m' + i)
    if (mesh) {
      stage.add(mesh)
      mesh.position.set(0, 0, 0)
      const box = new T.Box3().setFromObject(mesh, true),
        center = box.getCenter(new T.Vector3())
      const range = box.getSize(new T.Vector3())
      camera.position.copy(center).add(new T.Vector3(4, 3.8, 8))
      camera.lookAt(center)
      const span = Math.max(
        0.08,
        range.x * 0.48 + range.z * 0.29,
        range.y * 0.56 + range.z * 0.24 + range.x * 0.1,
      )
      camera.left = -(camera.right = span * 1.53)
      camera.bottom = -(camera.top = span)
      camera.updateProjectionMatrix()
      renderer.render(stage, camera)
      const c = document.createElement('canvas')
      c.width = 230
      c.height = 150
      c.getContext('2d').drawImage(renderer.domElement, 0, 0)
      pictures.set(list[i].asset, c)
      scene.add(mesh)
    }
    i++
    if (i < list.length) requestAnimationFrame(paint)
    else {
      releaseLighting(scene, renderer)
      dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    }
  }
  requestAnimationFrame(paint)
  return pictures
}
export function volume(host, ui) {
  const camera = new T.PerspectiveCamera(33, 1, 0.08, 300),
    renderer = new T.WebGLRenderer({ antialias: true })
  const el = renderer.domElement
  renderer.setPixelRatio(Math.min(1.7, devicePixelRatio))
  host.append(el)
  const controls = new OrbitControls(camera, el)
  controls.maxPolarAngle = Math.PI * 0.48
  controls.minDistance = 0.72
  const ray = new T.Raycaster()
  let model, box, last
  function draw() {
    if (!model) return
    box.visible = false
    const target =
      model.props.get(ui.selected()) ||
      model.scene.children.find((m) => m.userData.furniture === ui.selected())
    if (target) {
      box.setFromObject(target)
      box.visible = true
    }
    renderer.render(model.scene, camera)
  }
  function reset() {
    const [[cx, dx], [cz, dz]] = bounds(ui.plan())
    const dist = Math.max(dx / camera.aspect, dz) * 2.08
    controls.target.set(cx, 0.4, cz)
    camera.position.set(cx + dist * 0.23, dist * 0.91, cz + dist * 0.53)
    controls.update()
  }
  function refresh() {
    model?.dispose()
    const plan = ui.plan()
    model = sceneFor(plan)
    const { scene } = model
    scene.background = new T.Color('#eeece5')
    const h = ui.hour(),
      sun = Math.max(0, Math.sin(((h - 6) * Math.PI) / 12))
    scene.traverse((m) => {
      if (m.isDirectionalLight) {
        m.intensity = 0.36 + sun * 1.3
        m.position.set((h - 12) * 0.88, 6, 3)
      }
      if (m.isHemisphereLight) m.intensity = 0.92 + sun * 1.07
      if (m.userData.surface !== 'plaster' || m.parent !== scene) return
      // Retain full back walls behind shelves and pictures. Cut front and partition walls.
      function cut(x, z, dx, dz) {
        const back = dx > dz ? [x, z - 0.13] : [x - 0.13, z]
        return plan.rooms.some((r) => inside(back, r))
      }
      if (m.isInstancedMesh) {
        const x = new T.Matrix4(),
          y = new T.Matrix4().makeScale(1, 0.32, 1)
        for (let i = 0; i < m.count; i++) {
          m.getMatrixAt(i, x)
          if (x.elements[13] > plan.height) x.makeScale(0, 0, 0)
          else if (cut(x.elements[12], x.elements[14], x.elements[0], x.elements[10])) x.premultiply(y)
          m.setMatrixAt(i, x)
        }
        m.instanceMatrix.needsUpdate = true
        m.computeBoundingSphere()
      } else if (m.position.y > plan.height) m.visible = false
      else if (cut(m.position.x, m.position.z, m.scale.x, m.scale.z)) {
        m.scale.y *= 0.32
        m.position.y *= 0.32
      }
    })
    box = new T.BoxHelper(undefined, 0xcd6814)
    scene.add(box)
    draw()
  }
  const resize = new ResizeObserver(() => {
    size()
    draw()
  })
  function size() {
    const w = host.clientWidth,
      h = host.clientHeight
    camera.aspect = w / Math.max(1, h)
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
  }
  el.onpointerdown = (e) => {
    last = [e.clientX, e.clientY]
  }
  el.onpointerup = (e) => {
    if (!last || Math.hypot(last[0] - e.clientX, last[1] - e.clientY) > 5) return
    ray.setFromCamera(
      { x: (e.offsetX / el.clientWidth) * 2 - 1, y: 1 - (e.offsetY / el.clientHeight) * 2 },
      camera,
    )
    box.visible = false
    for (const hit of ray.intersectObjects(model.scene.children, true)) {
      let id,
        visible = true
      for (let m = hit.object; m; m = m.parent) {
        if (!m.visible) visible = false
        id = m.userData.furniture || (model.props.has(m.userData.loftId) ? m.userData.loftId : id)
      }
      if (!visible) continue
      const z = id || hit.object.userData.zone
      if (z) ui.select(z)
      break
    }
    draw()
  }
  size()
  reset()
  refresh()
  resize.observe(host)
  controls.addEventListener('change', draw)
  return {
    draw,
    refresh,
    dispose() {
      resize.disconnect()
      el.onpointerdown = el.onpointerup = null
      controls.removeEventListener('change', draw)
      controls.dispose()
      releaseLighting(model.scene, renderer)
      model.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      el.remove()
    },
  }
}
