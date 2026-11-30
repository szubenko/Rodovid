import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

test('PNG вкладки «Усі» зберігає повну схему з підвищеною роздільністю', async ({ page }) => {
  await page.goto('/isi-relatives/I1')
  const drawing = page.locator('[data-layer="coordinates"]')
  await expect(page.locator('[data-person-id="I1"]').first()).toBeVisible()
  const { width, height } = await drawing.evaluate(element => {
    const bounds = (element as SVGGraphicsElement).getBBox()
    return { width: bounds.width + 48, height: bounds.height + 48 }
  })
  const pending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Зберегти PNG', exact: true }).click()
  const download = await pending
  const file = readFileSync((await download.path())!)
  const scale = Math.min(4, 32_000 / Math.max(width, height), Math.sqrt(260_000_000 / (width * height)))
  const oldScale = Math.min(4, 32_000 / Math.max(width, height), Math.sqrt(200_000_000 / (width * height)))
  expect(scale).toBeGreaterThan(oldScale)
  expect(file.readUInt32BE(16)).toBe(Math.round(width * scale))
  expect(file.readUInt32BE(20)).toBe(Math.round(height * scale))
  const svgPending = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Зберегти SVG', exact: true }).click()
  const svgDownload = await svgPending
  expect(svgDownload.suggestedFilename()).toBe('rodovid-isi-relatives-I1.svg')
  const svg = readFileSync((await svgDownload.path())!, 'utf8')
  expect(svg).toContain('viewBox=')
  expect(svg).toContain('data-person-id="I1"')
  expect(svg).toContain('<text')
})

function cardBounds(page: Page, id: string) {
  return page.locator(`[data-person-id="${id}"] rect`).first().evaluate(el => {
    const { x, y, width, height } = (el as SVGGraphicsElement).getBBox()
    return { left: x, right: x + width, top: y, bottom: y + height, width }
  })
}

test('галочка «Розгорнути» відкриває всі гілки та повертає початкове дерево', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/isi-relatives/I1')
  const checkbox = page.getByRole('checkbox', { name: 'Розгорнути', exact: true })
  await expect(checkbox).not.toBeChecked()
  const tree = page.locator('[data-layer="layout"]')
  const visible = () => tree.evaluate(el => ({
    cards: [...el.querySelectorAll('[data-person-id]')].map(node => node.getAttribute('data-person-id')).sort(),
    links: [...el.querySelectorAll('[data-relationship-id]')].map(link => link.getAttribute('data-relationship-id')).sort(),
  }))
  const initial = await visible()
  // Start from a manually folded tree, so resetting to the defaults is observable.
  await page.locator('[data-ancestor-person-id="I1"]').press('Enter')
  await expect(page.locator('[data-person-id="I105"]')).toHaveCount(0)
  await checkbox.press('Space')
  await expect(checkbox).toBeChecked()
  await expect(tree.locator('[data-camera-control][aria-expanded="false"]')).toHaveCount(0)
  for (const id of ['I105', 'I298', 'I276', 'I10', 'I69']) {
    await expect(tree.locator(`[data-person-id="${id}"]`)).toHaveCount(1)
  }
  expect((await visible()).cards.length).toBeGreaterThan(initial.cards.length)
  await page.reload()
  await expect(checkbox).toBeChecked({ timeout: 90_000 })
  await checkbox.uncheck()
  await expect(checkbox).not.toBeChecked()
  expect(await visible()).toEqual(initial)
  await expect(page.locator('[data-children-person-id="I213"]')).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('[data-children-person-id="I105"]')).toHaveAttribute('aria-expanded', 'false')
})

test('правнуки Катерини Чабан стоять у найближчому ряду під своїми батьками', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/isi-relatives/I1')
  const toggle = (id: string) => page.locator(`[data-children-person-id="${id}"]`).press('Enter')
  for (const id of ['I105', 'I265', 'I271', 'I282', 'I287', 'I293', 'I274', 'I278', 'I289', 'I295']) await toggle(id)

  const checkRows = async () => {
    const families = [
      ['I276', ['I274', 'I275']], ['I280', ['I278', 'I279']],
      ['I290', ['I289']], ['I298', ['I295', 'I297']],
    ] as const
    const first = await cardBounds(page, 'I298')
    let previousRight = -Infinity
    const generation = (id: string) => page.locator(`[data-person-id="${id}"]`).getAttribute('data-generation')
    for (const [child, parents] of families) {
      const card = await cardBounds(page, child)
      const adults = await Promise.all(parents.map(id => cardBounds(page, id)))
      expect(Number(await generation(child))).toBe(Number(await generation(parents[0])) + 1)
      expect(card.top).toBeCloseTo(first.top)
      expect(card.top).toBeGreaterThan(Math.max(...adults.map(parent => parent.bottom)))
      expect(card.left).toBeGreaterThan(previousRight)
      const middle = adults.reduce((sum, parent) => sum + (parent.left + parent.right) / 2, 0) / adults.length
      expect((card.left + card.right) / 2).toBeCloseTo(middle)
      previousRight = card.right
    }
  }
  await checkRows()
  await toggle('I271')
  await expect(page.locator('[data-person-id="I276"]')).toHaveCount(0)
  await toggle('I271')
  await checkRows()
  await page.getByRole('button', { name: 'Компактні картки' }).click()
  await checkRows()
})

test('діти Чабанів залишаються разом, коли розгорнуті родини Ольги й Галини', async ({ page }) => {
  test.setTimeout(180_000)
  await page.goto('/isi-relatives/I1')
  const toggle = (id: string) => page.locator(`[data-children-person-id="${id}"]`).press('Enter')
  for (const id of ['I105', 'I106', 'I54', 'I55', 'I210', 'I212']) await toggle(id)
  const row = (ids: string[]) => Promise.all(ids.map(id => cardBounds(page, id)))
  const midpoint = (first: { left: number }, last: { right: number }) => (first.left + last.right) / 2
  const checkFamilies = async () => {
    const chabans = await row(['I257', 'I258', 'I259', 'I260'])
    const havals = await row(['I211', 'I210', 'I262', 'I212'])
    const adults = [...chabans, ...havals]
    for (const [i, next] of adults.slice(1).entries()) {
      expect(next.top).toBeCloseTo(adults[i]!.top)
      expect(next.left).toBeGreaterThan(adults[i]!.right)
    }
    const [mykhailo, stefania] = await row(['I54', 'I177'])
    expect(midpoint(chabans[0]!, chabans[3]!)).toBeCloseTo(midpoint(mykhailo!, stefania!))
    const [iryna, niece, nephew] = await row(['I261', 'I263', 'I264'])
    expect(iryna!.top).toBeGreaterThan(havals[0]!.bottom)
    expect(niece!.top).toBeCloseTo(iryna!.top)
    expect(nephew!.top).toBeCloseTo(iryna!.top)
    expect(midpoint(iryna!, iryna!)).toBeCloseTo(midpoint(havals[0]!, havals[1]!))
    expect(midpoint(niece!, nephew!)).toBeCloseTo(midpoint(havals[2]!, havals[3]!))
  }
  await checkFamilies()
  await toggle('I55')
  await expect(page.locator('[data-person-id="I210"]')).toHaveCount(0)
  await toggle('I55')
  await checkFamilies()
  await page.getByRole('button', { name: 'Компактні картки' }).click()
  await checkFamilies()
})

test('сестри Ірини залишаються поруч, коли відкриті діти Олі та Любові', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/isi-relatives/I1')
  const card = (id: string) => cardBounds(page, id)
  const checkFamily = async () => {
    const [iryna, yevhen, olia, oksana, liubov] = await Promise.all([
      card('I3'), card('I220'), card('I213'), card('I214'), card('I215'),
    ])
    const adults = [iryna, yevhen, olia, oksana, liubov]
    for (const [index, next] of adults.slice(1).entries()) {
      const previous = adults[index]!
      expect(next.top).toBeCloseTo(previous.top)
      expect(next.left - previous.right).toBeGreaterThan(0)
      expect(next.left - previous.right).toBeLessThan(previous.width * 2)
    }
    const [taras, ivan, andriia] = await Promise.all([card('I221'), card('I222'), card('I217')])
    expect(taras.top).toBeGreaterThan(olia.bottom)
    expect(ivan.top).toBeCloseTo(taras.top)
    expect(andriia.top).toBeGreaterThan(liubov.bottom)
    const [serhii, natalia] = await Promise.all([card('I1'), card('I216')])
    expect(serhii.top).toBeGreaterThan(iryna.bottom)
    expect(serhii.top).toBeCloseTo(taras.top)
    expect(natalia.top).toBeCloseTo(serhii.top)
  }
  await checkFamily()
  const toggle = page.locator('[data-children-person-id="I213"]')
  await toggle.press('Enter')
  await expect(page.locator('[data-person-id="I220"]')).toHaveCount(0)
  await toggle.press('Enter')
  await checkFamily()
  await page.getByRole('button', { name: 'Компактні картки' }).click()
  await checkFamily()
})

test('із центром на Сергієві обидва сини Наталії розташовані під нею', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/isi-relatives/I1')
  const toggle = page.locator('[data-children-person-id="I216"]')
  const card = (id: string) => cardBounds(page, id)
  const checkRow = async () => {
    const [mother, andrii, danyl] = await Promise.all([card('I216'), card('I218'), card('I219')])
    expect(andrii.top).toBeGreaterThan(mother.bottom)
    expect(danyl.top).toBeCloseTo(andrii.top)
    expect(Math.min(andrii.right, danyl.right)).toBeLessThan(Math.max(andrii.left, danyl.left))
    const midpoint = (Math.min(andrii.left, danyl.left) + Math.max(andrii.right, danyl.right)) / 2
    expect(midpoint).toBeCloseTo((mother.left + mother.right) / 2)
  }
  await checkRow()
  await toggle.press('Enter')
  await expect(page.locator('[data-person-id="I218"], [data-person-id="I219"]')).toHaveCount(0)
  await toggle.press('Enter')
  await checkRow()
  await page.getByRole('button', { name: 'Компактні картки' }).click()
  await checkRow()
})

test('гілки дітей зазначених осіб початково розгорнуті й можуть згортатися', async ({ page }) => {
  test.setTimeout(120_000)
  for (const [parent, children] of [['I213', ['I221', 'I222']], ['I215', ['I217']], ['I216', ['I218', 'I219']]] as const) {
    await page.goto(`/isi-relatives/${parent}`)
    const toggle = page.locator(`[data-children-person-id="${parent}"]`)
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    for (const child of children) await expect(page.locator(`[data-person-id="${child}"]`)).toHaveCount(1)
    await toggle.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await page.reload()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  }
})

test('гілка Наді відкривається поруч із Яковом без розтягування дерева', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/isi-relatives/I1')
  await expect(page.locator('[data-children-person-id="I5"]')).toHaveCount(0)
  const card = (id: string) => page.locator(`[data-person-id="${id}"] rect`).first().boundingBox()
  const relatives = ['I9', 'I6', 'I4', 'I2', 'I1']
  const positions = async () => {
    const anchor = (await card('I5'))!
    return Promise.all(relatives.map(async id => (await card(id))!.x - anchor.x))
  }
  const before = await positions()
  const toggle = page.locator('[data-half-sibling-parent-id="I5"]')
  await toggle.press('Enter')
  await expect(page.locator('[data-person-id="I10"]')).toHaveCount(1)
  const yakiv = (await card('I5'))!, nadia = (await card('I87'))!
  expect(Math.abs(nadia.x - yakiv.x)).toBeLessThan(yakiv.width * 3)
  const after = await positions()
  after.forEach((x, index) => expect(x, relatives[index]).toBeCloseTo(before[index]!, 1))
  const overlap = await page.locator('[data-person-id]').evaluateAll(nodes => {
    const cards = nodes.map(node => ({ id: node.getAttribute('data-person-id'), rect: node.querySelector('rect')!.getBoundingClientRect() }))
    return cards.flatMap((a, i) => cards.slice(i + 1).filter(b =>
      Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left) > .5
      && Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > .5).map(b => [a.id, b.id]))
  })
  expect(overlap).toEqual([])
  await toggle.press('Enter')
  await expect(page.locator('[data-person-id="I87"], [data-person-id="I10"]')).toHaveCount(0)
  const restored = await positions()
  restored.forEach((x, index) => expect(x, relatives[index]).toBeCloseTo(before[index]!, 1))
})

test('Усі відкривається зі згорнутими дітьми та зберігає розгортання', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/isi-relatives/I108')
  await expect(page.getByRole('link', { name: 'Усі', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.locator('[data-person-id="I202"]')).toHaveCount(0)
  const toggle = page.locator('[data-children-person-id="I108"]')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('[data-person-id="I202"]')).toHaveCount(1)
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
})

test('Усі відкриває гілки домашньої особи', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/isi-relatives/I1')
  await expect(page.locator('[data-person-id="I1"]')).toHaveCount(1, { timeout: 90_000 })
  await expect(page.locator('[data-person-id="I108"]')).toHaveCount(1)
  await expect(page.locator('[data-person-id="I202"]')).toHaveCount(0)
  await expect(page.locator('[data-children-person-id="I108"]')).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('[data-person-id="I55"]')).toHaveCount(1)
  await expect(page.locator('[data-person-id="I109"]')).toHaveCount(1)
  await expect(page.locator('[data-children-person-id="I55"]')).toHaveAttribute('aria-expanded', 'false')
  const edges = (ids: string[]) => Promise.all(ids.map(async id => {
    const rect = await page.locator(`[data-person-id="${id}"] rect`).first().boundingBox()
    return { left: rect!.x, right: rect!.x + rect!.width }
  }))
  const sydir = await edges(['I31', 'I40', 'I38', 'I109', 'I180', 'I181', 'I182'])
  const chaban = await edges(['I34', 'I41', 'I56', 'I60', 'I54', 'I55'])
  expect(Math.max(...sydir.map(card => card.right))).toBeLessThan(Math.min(...chaban.map(card => card.left)))
  // Yakiv's parents and their ancestors stay on opposite sides of the
  // vertical line through his card, including the generations above them.
  const line = await edges(['I5'])
  const fatherBranch = await edges(['I9', 'I12', 'I11'])
  const motherBranch = await edges(['I6', 'I33', 'I78'])
  const axis = (line[0]!.left + line[0]!.right) / 2
  expect(Math.max(...fatherBranch.map(card => card.right))).toBeLessThan(axis)
  expect(Math.min(...motherBranch.map(card => card.left))).toBeGreaterThan(axis)
  await page.locator('[data-children-person-id="I109"]').press('Enter')
  const christina = page.locator('[data-person-id="I109"] rect').first()
  const vasyl = page.locator('[data-person-id="I183"] rect').first()
  const first = await christina.boundingBox()
  const second = await vasyl.boundingBox()
  expect(Math.min(first!.x + first!.width, second!.x + second!.width))
    .toBeLessThanOrEqual(Math.max(first!.x, second!.x))
  const overlap = await page.locator('[data-person-id]').evaluateAll(nodes => {
    const cards = nodes.map(node => ({ id: node.getAttribute('data-person-id'), rect: node.querySelector('rect')!.getBoundingClientRect() }))
    return cards.flatMap((a, i) => cards.slice(i + 1).filter(b =>
      Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left) > .5
      && Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > .5)
      .map(b => [a.id, b.id]))
  })
  expect(overlap).toEqual([])
})

test('оновлює стару сесію до нової початкової конфігурації', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/isi-relatives/I108')
  const toggle = page.locator('[data-children-person-id="I108"]')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await page.evaluate(() => {
    const key = 'rodovid:view-session:v1'
    const saved = JSON.parse(sessionStorage.getItem(key)!)
    delete saved.allBranchDefaultsVersion
    sessionStorage.setItem(key, JSON.stringify(saved))
  })
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(page.locator('[data-person-id="I202"]')).toHaveCount(0)
})

test('діти Степана залишаються під подружжям', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/isi-relatives/I1')
  await page.locator('[data-children-person-id="I107"]').press('Enter')
  const open = page.locator('[data-children-person-id="I196"]')
  await expect(open).toHaveAttribute('aria-expanded', 'false', { timeout: 90_000 })
  await open.press('Enter')
  const card = async (id: string) => {
    const node = page.locator(`[data-person-id="${id}"]`)
    const rect = await node.locator('rect').first().boundingBox()
    return { rect: rect!, generation: Number(await node.getAttribute('data-generation')) }
  }
  const stepan = await card('I196'), lesia = await card('I197')
  const andrii = await card('I198'), nataliia = await card('I199')
  expect(lesia.generation).toBe(stepan.generation)
  expect(Math.abs(lesia.rect.x - stepan.rect.x)).toBeLessThan(stepan.rect.width * 3)
  expect(andrii.generation).toBe(stepan.generation + 1)
  expect(nataliia.generation).toBe(andrii.generation)
  expect(Math.min(andrii.rect.x, nataliia.rect.x)).toBeGreaterThan(Math.min(stepan.rect.x, lesia.rect.x) - stepan.rect.width * 3)
  const overlap = await page.locator('[data-person-id]').evaluateAll(nodes => {
    const cards = nodes.map(node => ({ id: node.getAttribute('data-person-id'), rect: node.querySelector('rect')!.getBoundingClientRect() }))
    return cards.flatMap((a, i) => cards.slice(i + 1).filter(b =>
      Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left) > .5
      && Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top) > .5).map(b => [a.id, b.id]))
  })
  expect(overlap).toEqual([])
})
