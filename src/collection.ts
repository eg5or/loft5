import * as T from 'three'
import { materials } from './finishes.js'
import { Library, Batch, gold, ink, ivory } from './collection-mesh.js'
import { curtains, wallOffset, wallPrint } from './collection-room.js'
import { seating, bed } from './collection-fabric.js'
import { leafy } from './collection-plants.js'
import { tables, books, cabinet, cabinetry, plumbing, wardrobe } from './collection-fixtures.js'
import type { World } from './world.js'
import type { Furniture } from './types.js'

export interface Spec {
  asset: string
  name: string
  type: Furniture['type']
  size: [number, number, number]
}
export const botany = [
  ['strelitzia', 'Стрелиция', 2.1],
  ['ficus', 'Фикус лирата', 1.8],
  ['monstera', 'Монстера', 1.4],
  ['sansevieria', 'Сансевиерия', 0.95],
  ['bamboo', 'Бамбук', 1.9],
  ['fern', 'Папоротник', 0.65],
  ['olive', 'Олива', 2.1],
  ['areca', 'Пальма арека', 1.8],
  ['ivy', 'Плющ', 0.56],
  ['aloe', 'Алоэ', 0.55],
  ['anthurium', 'Антуриум', 0.86],
  ['calathea', 'Калатея', 0.84],
  ['spathiphyllum', 'Спатифиллум', 0.84],
  ['yucca', 'Юкка', 1.63],
  ['banana', 'Банан', 1.85],
] as const
const item = (asset: string, name: string, type: Furniture['type'], ...size: Spec['size']): Spec => ({
  asset,
  name,
  type,
  size,
})
export const catalog: Spec[] = [
  item('sofa.lagoon', 'Диван букле', 'sofa', 2.82, 0.88, 1.07),
  item('sofa.chesterfield', 'Честерфилд', 'sofa', 2.48, 0.93, 1.02),
  item('chair.cloud', 'Кресло', 'sofa', 0.9, 0.86, 0.92),
  item('chair.dine', 'Стул', 'sofa', 0.55, 0.97, 0.56),
  item('ottoman.round', 'Пуф', 'sofa', 0.58, 0.85, 0.58),
  item('table.travertine', 'Журнальный столик', 'table', 1.54, 0.35, 0.75),
  item('table.pedestal', 'Приставной столик', 'table', 0.45, 0.57, 0.45),
  item('desk.writer', 'Письменный стол', 'table', 2.13, 0.77, 0.73),
  item('table.dinner', 'Обеденный стол', 'table', 1.89, 0.76, 0.9),
  item('light.floor', 'Торшер', 'lamp', 0.53, 1.79, 0.53),
  item('light.paper', 'Бумажный светильник', 'lamp', 0.39, 1.16, 0.39),
  item('light.desk', 'Лампа', 'lamp', 0.27, 0.55, 0.27),
  item('shelf.library', 'Библиотека', 'shelf', 1.2, 2.38, 0.35),
  item('shelf.linen', 'Бельевой шкаф', 'shelf', 0.93, 2.35, 0.43),
  item('cabinet.oak', 'Комод', 'cabinet', 1.43, 0.83, 0.47),
  item('wardrobe.walnut', 'Гардероб', 'box', 1.93, 2.62, 0.55),
  item('bed.platform', 'Кровать', 'box', 1.93, 0.61, 2.25),
  item('kitchen.sink', 'Мойка', 'box', 1.96, 0.91, 0.665),
  item('kitchen.range', 'Духовой шкаф', 'box', 1.18, 0.91, 0.665),
  item('kitchen.island', 'Кухонный остров', 'table', 1.92, 0.918, 0.86),
  item('bath.tub', 'Ванна', 'box', 1.84, 0.63, 0.84),
  item('bath.vanity', 'Раковина', 'box', 1.84, 0.87, 0.52),
  item('bath.wc', 'Сантехника', 'box', 0.43, 0.53, 0.68),
  ...botany.map(([key, title, h]) => {
    const d = +(h * 0.18 + 0.21).toFixed(2)
    return item('plant.' + key, title, 'box', d, h, d)
  }),
]

function light(b: Batch) {
  const { parent, w, h, d, o } = b
  const shade = parent.children.find((n) => n instanceof T.Mesh && n.material?.emissive.getHex() !== 0) as
    T.Mesh<T.BufferGeometry, T.MeshStandardMaterial> | undefined
  if (!shade) return
  for (const mesh of parent.children.slice())
    if (mesh !== shade && mesh instanceof T.Mesh) mesh.removeFromParent()
  const material = o.material ?? 'brass'
  b.cylinder(material, ink, 0, h * 0.014, 0, w * 0.366, h * 0.028, w * 0.35, 36)
  b.cylinder(material, gold, 0, h * 0.029, 0, w * 0.311, h * 0.007, w * 0.316, 36)
  b.cylinder(material, ink, 0, h * 0.413, 0, w * 0.023, h * 0.789, w * 0.021, 12)
  for (let i = 0; i < 4; i++)
    b.cylinder('brass', gold, 0, h * (0.04 + i * 0.154), 0, w * 0.027, 0.021, w * 0.027, 16)
  if (o.asset === 'light.paper') {
    const profile = [
      [0, 0.22],
      [0.23, 0.23],
      [0.36, 0.282],
      [0.396, 0.36],
      [0.24, 0.43],
      [0.38, 0.465],
      [0.46, 0.577],
      [0.36, 0.645],
      [0.23, 0.69],
      [0.36, 0.762],
      [0.486, 0.83],
      [0.39, 0.933],
      [0.163, 0.973],
      [0, 0.973],
    ]
    shade.geometry = new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(r * w, h * y)),
      40,
    )
    shade.position.y = 0
    shade.scale.setScalar(1)
  } else {
    // A woven skirt with turned hems breaks up the direct view of the bulb.
    const shell = new T.CylinderGeometry(0.35, 0.5, 1, 96, 10, true)
    const p = shell.attributes.position
    const fabric = new T.BufferAttribute(new Float32Array(p.count * 3), 3)
    for (let i = 0; i < p.count; i++) {
      const fold = Math.cos(48 * Math.atan2(p.getX(i), p.getZ(i)))
      const factor = 1 + fold * 0.014
      const rim = 1 - 1.94 * p.getY(i) ** 2
      const light = (0.87 + 0.13 * fold) * rim
      fabric.setXYZ(i, light, light * (0.74 + 0.26 * rim), light * (0.48 + 0.52 * rim))
      p.setXYZ(i, p.getX(i) * factor, p.getY(i), p.getZ(i) * factor)
    }
    shell.setAttribute('color', fabric)
    shade.material.vertexColors = true
    shade.material.userData.pleated = true
    shell.computeVertexNormals()
    shade.geometry = shell
    for (const rim of [-1, 1]) {
      const radius = w * (rim === 1 ? 0.351 : 0.501)
      b.add(
        'brass',
        gold,
        new T.TorusGeometry(radius, 0.0047, 5, 50),
        0,
        h * (0.82 + 0.18 * rim),
        0,
        Math.PI * 0.5,
      )
    }
    b.cylinder('brass', gold, 0, h * 0.658, 0, w * 0.054, 0.136, w * 0.043)
    b.cylinder('brass', gold, 0, h * 0.994, 0, w * 0.041, 0.015, w * 0.025)
    const plate = new T.Mesh(
      new T.CircleGeometry(w * 0.483, 30),
      new T.MeshBasicMaterial({ color: new T.Color(3.1, 2.1, 1.08) }),
    )
    plate.rotation.x = Math.PI * 0.5
    plate.position.y = h * 0.645
    parent.add(plate)
    b.lib.steps.push(() => {
      plate.visible = !!b.lib.world.lamps.get(o.id)
    })
  }
  shade.material.color.set(o.color ?? ivory)
  shade.material.emissive.set('#efab68')
  const bulb = parent.children.find((n) => n instanceof T.PointLight) as T.PointLight | undefined
  b.lib.steps.push(() => {
    const on = b.lib.world.lamps.get(o.id)
    if (bulb) bulb.intensity = on ? Math.min(2.1, h * 0.87) : 0
    shade.material.emissiveIntensity = on ? 0.89 : 0
  })
}

const library = new Map(catalog.map((s) => [s.asset, s]))
export function decorate(scene: T.Scene, world: World): (dt: number, camera: T.Camera) => void {
  const lib = new Library(world)
  const home = world.plan.style === 'residence'
  if (home) curtains(scene, lib)
  for (const original of world.plan.objects) {
    const asset = original.asset
    if (!asset || library.get(asset)?.type !== original.type) continue
    // Very small imported helper boxes retain the base collision proxy.
    if (original.size.some((n, i) => n < library.get(asset)!.size[i] * 0.32)) continue
    const group = scene.getObjectByName(original.id)
    if (!group) continue
    const color = original.color ?? materials.find((m) => m.key === original.material)?.color
    const o = color
      ? {
          ...original,
          color,
          get at() {
            return original.at
          },
        }
      : original
    const b = lib.batch(group, o)
    // Keep the live drawer driver and switching light. All visual meshes use
    // local coordinates beneath the engine's collider/interaction anchor.
    if (o.type === 'cabinet') {
      for (const n of group.children.slice()) {
        if (n instanceof T.Group) n.clear()
        else n.removeFromParent()
      }
    } else if (o.type !== 'lamp') group.clear()
    if (asset.startsWith('plant.')) leafy(b)
    else if (asset === 'bed.platform') bed(b)
    else if (asset === 'wardrobe.walnut') wardrobe(b)
    else if (asset === 'kitchen.sink' || asset === 'kitchen.range' || asset === 'bath.vanity') cabinetry(b)
    else if (asset.startsWith('bath.')) plumbing(b)
    else if (o.type === 'sofa') {
      seating(b)
      if (home && asset.startsWith('sofa.')) {
        const dist = wallOffset(lib, o)
        if (dist) wallPrint(b, dist)
      }
    } else if (o.type === 'table') tables(b)
    else if (o.type === 'lamp') light(b)
    else if (o.type === 'shelf') books(b)
    else if (o.type === 'cabinet') cabinet(b)
    b.build()
  }
  return (dt, camera) => {
    for (const tick of lib.steps) tick(dt, camera)
  }
}
