import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { walk } from '../bin/walk.mjs'
import { compile, validate, catalog, materials } from '../dist/index.js'
import { buildScene, release } from '../dist/scene.js'

const folder = new URL('../skills/', import.meta.url)
const guides = new Map(
  readdirSync(folder, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map(({ name }) => [name, readFileSync(new URL(name + '/SKILL.md', folder), 'utf8')]),
)
test('every installed topic resolves through the main skill', () => {
  const entry = guides.get('loft5')
  for (const [name, guide] of guides) {
    const header = guide.split('---')[1]
    assert.ok(header.includes('name: ' + name + '\n'), name)
    if (name !== 'loft5') assert.ok(entry.includes(name.slice(6)), name)
    for (const [, target] of guide.matchAll(/\b(loft5-[a-z]+(?:-[a-z]+)*)\/SKILL\.md/g))
      assert.ok(guides.has(target), target)
  }
})
const snippets = new Map()
for (const [name, text] of guides) {
  for (const [, raw] of text.matchAll(/```json\s*([\s\S]*?)```/g)) {
    const plan = JSON.parse(raw)
    if (!plan.rooms) continue
    snippets.set(name, plan)
    test('playable skill example ' + name + ' / ' + plan.id, async () => {
      assert.deepEqual(validate(plan), [])
      for (const o of plan.objects) {
        if (o.asset)
          assert.ok(
            catalog.some((a) => a.asset === o.asset && a.type === o.type),
            o.asset,
          )
        if (o.material)
          assert.ok(
            materials.some((m) => m.key === o.material),
            o.material,
          )
      }
      const result = await walk(plan)
      assert.ok(result.ok, JSON.stringify(result.issues))
    })
  }
}
test('the close-up guide creates actual furnishings and a filled vessel without a demo host', () => {
  assert.ok(snippets.has('loft5-space'))
  const plan = snippets.get('loft5-photorealism')
  const w = compile(plan)
  const { scene } = buildScene(w)
  try {
    assert.ok(scene.getObjectByName('loft5/still-life'))
    const tea = w.devices.things.get('tea')
    assert.equal(tea.amount, 225)
    assert.equal(tea.water, false)
    assert.equal(tea.color, 0xb55a1c)
  } finally {
    release(scene)
  }
})
