import { expect, test } from '@playwright/test'

test('фонотека відкривається поверх сторінки та закривається', async ({ page }) => {
  await page.goto('/tree/I1')
  const trigger = page.getByRole('button', { name: 'Родинна фонотека' })
  await trigger.click()
  const panel = page.getByLabel('Родинна фонотека', { exact: true }).last()
  await expect(panel).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Музичний супровід' })).toBeVisible()
  await expect(panel.getByRole('heading', { name: 'Голоси минулого' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await trigger.click()
  await panel.getByRole('button', { name: 'Закрити фонотеку' }).click()
  await expect(panel).toBeHidden()
  await trigger.click()
  await expect(panel).toBeVisible()
  await trigger.click()
  await expect(panel).toBeHidden()
})

test('перемотування переходить до вибраного місця', async ({ page }) => {
  await page.goto('/tree/I1')
  await page.getByRole('button', { name: 'Родинна фонотека' }).click()
  const panel = page.getByLabel('Родинна фонотека', { exact: true }).last()
  await panel.getByRole('button', { name: /2008 01 07 Гаваль С\.І\. 02/ }).click()
  const audio = page.locator('audio[data-audio="music"]')
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).duration)).toBeGreaterThan(100)
  const slider = panel.getByRole('slider', { name: 'Позиція відтворення' })
  const box = await slider.boundingBox()
  if (!box) throw new Error('Шкала прогресу не видима')
  await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2)
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeGreaterThan(80)
  await page.waitForTimeout(1500)
  expect(await audio.evaluate(element => (element as HTMLAudioElement).currentTime)).toBeGreaterThan(80)
})

test('три родинні записи відтворюються зі статичних файлів', async ({ page }) => {
  await page.goto('/tree/I1')
  const audio = page.locator('audio[data-audio="music"]')
  await expect(audio).not.toHaveAttribute('src')
  await page.getByRole('button', { name: 'Родинна фонотека' }).click()
  await expect(audio).not.toHaveAttribute('src')
  const panel = page.getByLabel('Родинна фонотека', { exact: true }).last()
  for (const [title, path] of [
    ['2008 01 07 Гаваль С.І. 01', '/assets/audio/family/2008-01-07-haval-si-01.mp3'],
    ['2008 01 07 Гаваль С.І. 02', '/assets/audio/family/2008-01-07-haval-si-02.mp3'],
    ['2009 01 06 Мама', '/assets/audio/family/2009-01-06-mama.mp3'],
  ] as const) {
    await panel.getByRole('button', { name: new RegExp(title.replaceAll('.', '\\.')) }).click()
    await expect(audio).toHaveAttribute('src', path)
    await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).paused)).toBe(false)
  }
  await page.mouse.click(5, 5)
  await expect(panel).toBeHidden()
  await expect.poll(() => audio.evaluate(element => (element as HTMLAudioElement).paused)).toBe(false)
})
