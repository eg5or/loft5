import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cityAtlas } from '../dist/atmosphere-sky.js'

test('the street and occupied façades share one texture and keep their night detail', () => {
  const city = cityAtlas(2417)
  const { data, width, height } = city.image
  assert.equal(width, 2048)
  assert.equal(height, 512)
  const channel = (x, y, c) => data[(y * width + x) * 4 + c]
  // Traffic markings alternate along the road and do not repeat vertically.
  const stripe = channel(65, 39, 0)
  assert.ok(stripe > channel(65, 41, 0))
  assert.ok(stripe > channel(115, 39, 0))
  for (let x = 0; x < width; x++) {
    for (let y = 0; y <= 80; y++) assert.equal(channel(x, y, 3), 255)
  }
  let cool = 0,
    warm = 0
  const luminance = new Set()
  for (let y = 135; y < 300; y++) {
    for (let x = 0; x < width; x++) {
      const emission = channel(x, y, 2)
      if (emission < 50) continue
      luminance.add(emission)
      const tint = channel(x, y, 1)
      if (tint < 70) cool++
      if (tint > 150) warm++
    }
  }
  assert.ok(cool > 100 && warm > cool)
  assert.ok(luminance.size > 64)
  city.dispose()
})
