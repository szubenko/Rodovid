import { expect, test } from '@playwright/test'
import fixture from '../fixtures/data-contract/full.json' with { type: 'json' }
import { familyDataSchema } from '../../src/data/schema'

test('Омськ показується один раз у кімнаті I108', async ({ page }) => {
  await page.goto('/person/I108')
  const places = page.locator('#places')
  await places.scrollIntoViewIfNeeded()
  const choice = places.getByLabel('Список місць').getByRole('button', { name: /^Омськ/ })
  await expect(choice).toHaveCount(1)
  await expect(choice).not.toContainText('Точне розташування не вказано')
  await choice.click()
  await expect(places.locator('[data-place-marker][aria-pressed="true"]')).toHaveAttribute('aria-label', /Омськ/)
})

test('Стара Сіль показується один раз у кімнаті I107', async ({ page }) => {
  await page.goto('/person/I107')
  const places = page.locator('#places')
  await places.scrollIntoViewIfNeeded()
  const choice = places.getByLabel('Список місць').getByRole('button', { name: /^Стара Сіль/ })
  await expect(choice).toHaveCount(1)
  await expect(choice).not.toContainText('Точне розташування не вказано')
  await choice.click()
  await expect(places.locator('[data-place-marker][aria-pressed="true"]')).toHaveAttribute('aria-label', /Стара Сіль/)
})

test('область без точної точки показується на карті як територія', async ({ page }) => {
  await page.goto('/person/I41')
  const places = page.locator('#places')
  await places.scrollIntoViewIfNeeded()
  const area = places.locator('.rodovid-place-area')
  const choice = places.getByLabel('Список місць').getByRole('button', { name: 'Челябінська область' })
  await expect(area).toBeVisible()
  await choice.click()
  await expect(choice).toHaveAttribute('aria-pressed', 'true')
  await expect(area).toHaveAttribute('fill-opacity', '0.32')
  await expect(choice).not.toContainText('Точне розташування не вказано')
})

for (const [personId, name, regionIndex] of [
  ['I259', 'Львівська область', 11],
  ['I273', 'Івано-Франківська область', 12],
] as const) {
  test(`${name} виділяється повним контуром`, async ({ page }) => {
    await page.goto(`/person/${personId}`)
    const places = page.locator('#places')
    await places.scrollIntoViewIfNeeded()
    const choice = places.getByLabel('Список місць').getByRole('button', { name })
    const area = places.locator('.rodovid-place-area')
    await expect(area).toBeVisible()
    await expect(area).toHaveAttribute('d', (await places.locator('.rodovid-place-region').nth(regionIndex).getAttribute('d'))!)
    await choice.click()
    await expect(choice).toHaveAttribute('aria-pressed', 'true')
    await expect(area).toHaveAttribute('fill-opacity', '0.32')
    await expect(choice).not.toContainText('Точне розташування не вказано')
  })
}

test('місця народження дітей видно на карті батька', async ({ page }) => {
  await page.goto('/person/I183')
  const places = page.locator('#places')
  await places.scrollIntoViewIfNeeded()
  const marker = places.locator('[data-place-marker][aria-label^="Стара Ропа"]')
  await expect(marker).toBeVisible()
  await expect(places.getByLabel('Список місць')).not.toContainText('Народження доньки')
  await marker.click()
  await expect(marker).toHaveAttribute('aria-pressed', 'true')
})

test('підписи близьких місць не накладаються після зміни розміру карти', async ({ page }) => {
  await page.goto('/person/I183')
  const places = page.locator('#places')
  await places.scrollIntoViewIfNeeded()
  const labels = places.locator('.rodovid-place-label')
  await expect(labels).toHaveCount(2)
  for (const width of [1000, 700]) {
    await page.setViewportSize({ width, height: 800 })
    await expect.poll(async () => {
      const [a, b] = await Promise.all([labels.nth(0).boundingBox(), labels.nth(1).boundingBox()])
      return !!a && !!b && (a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y)
    }).toBe(true)
  }
})

test('unprepared places show location information without invented markers or tile requests', async ({ page }) => {
  const family = familyDataSchema.parse(fixture); family.datasetKind = 'family'
  delete family.places[0]!.coordinates
  await page.route('**/data/family.json', route => route.fulfill({ json: family }))
  let tiles = 0
  await page.route('https://tile.openstreetmap.org/**', route => { tiles++; return route.abort() })
  await page.goto('/person/I1')
  await page.locator('#places').scrollIntoViewIfNeeded()
  await expect(page.getByLabel('Географічна карта місць')).toBeVisible()
  await expect(page.locator('#places')).toContainText('Точне розташування не вказано')
  await expect(page.locator('#places')).not.toContainText('Шлюб')
  await expect(page.locator('[data-place-marker]')).toHaveCount(0)
  expect(tiles).toBe(0)
})

test('local outline, shared marker and keyboard selection work without external map requests', async ({ page }, info) => {
  const family = familyDataSchema.parse(fixture); family.datasetKind = 'family'
  const place = family.claims.find(c => c.field === 'place')!
  family.claims.push({ ...place, id: 'birth-place', target: { kind: 'event', id: 'event-birth' } })
  await page.route('**/data/family.json', route => route.fulfill({ json: family }))
  let tiles = 0
  await page.route('https://tile.openstreetmap.org/**', route => { tiles++; return route.abort() })
  await page.goto('/person/I1')
  const places = page.locator('#places')
  await places.scrollIntoViewIfNeeded()
  await expect(places.locator('[data-place-marker]')).toHaveCount(1)
  await expect(places.locator('.rodovid-place-region')).toHaveCount(27)
  await expect(places.locator('.leaflet-tile')).toHaveCount(0)
  await expect(places.locator('.leaflet-control-zoom')).toHaveCount(0)
  expect(tiles).toBe(0)
  await places.locator('[data-place-marker]').focus()
  await page.keyboard.press('Enter')
  const list = places.getByLabel('Список місць')
  await expect(list.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  await expect(list).not.toContainText('Народження')
  await expect(list).not.toContainText('Шлюб')
  await expect(places).not.toContainText('Координати:')
  await expect(places).not.toContainText('альтернативне місце')
  await expect(places.locator('.leaflet-popup-content')).toHaveCount(0)
  await expect(places.locator('.rodovid-place-dot')).toHaveCSS('width', '16px')
  await expect(places.locator('.leaflet-control-attribution')).toContainText('geoBoundaries')
  await expect(places).not.toContainText('Підкладка карти недоступна')
  await places.screenshot({ path: info.outputPath('places.png') })
  expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})

test('Petro Plastun has two named red points and one list entry per place', async ({ page }, info) => {
  let tiles = 0
  await page.route('https://tile.openstreetmap.org/**', route => { tiles++; return route.abort() })
  await page.goto('/person/I68')
  const places = page.locator('#places')
  await places.scrollIntoViewIfNeeded()
  await expect(places.locator('[data-place-marker]')).toHaveCount(2)
  await expect(places.locator('.rodovid-place-region')).toHaveCount(27)
  await expect(places.locator('.leaflet-tile')).toHaveCount(0)
  await expect(places.locator('.leaflet-control-zoom')).toHaveCount(0)
  expect(tiles).toBe(0)
  const list = places.getByLabel('Список місць')
  const birth = list.getByRole('button', { name: /Чапліївка/ })
  const death = list.getByRole('button', { name: /Краматорськ/ })
  await expect(list.getByRole('button')).toHaveCount(2)
  await expect(birth).not.toContainText('Народження')
  await expect(death).not.toContainText('Смерть')
  await expect(places).not.toContainText('Назва та джерело')
  await expect(places).not.toContainText('альтернативне місце')
  await expect(places.locator('.rodovid-place-label')).toHaveCount(2)
  for (const label of await places.locator('.rodovid-place-label').all()) {
    const bounds = await label.boundingBox()
    expect(bounds!.height).toBeLessThan(40)
    expect(bounds!.width).toBeGreaterThan(40)
  }
  await death.click()
  await expect(death).toHaveAttribute('aria-pressed', 'true')
  await expect(places.locator('[data-place-marker][aria-pressed="true"]')).toHaveAttribute('aria-label', /Краматорськ/)
  const birthMarker = places.locator('[data-place-marker][aria-label^="Чапліївка"]')
  await birthMarker.focus()
  await page.keyboard.press('Enter')
  await expect(birth).toHaveAttribute('aria-pressed', 'true')
  await places.locator('[data-place-marker][aria-label^="Краматорськ"]').click()
  await expect(death).toHaveAttribute('aria-pressed', 'true')
  await birth.click()
  await places.screenshot({ path: info.outputPath('petro-places.png') })
  expect(await page.locator('html').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width)
})
