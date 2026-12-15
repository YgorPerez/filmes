// The Finder intro (#1808): the F draws itself over the first page a browser
// session opens, in under 1.5 s, and never again in that session; a tap
// skips it, and reduced motion never sees it.

import { expect, test } from './support'

const intro = (page: import('@playwright/test').Page) => page.locator('#intro')

test('a cold open plays the intro once, not on the next page', async ({
  page,
}) => {
  await page.goto('/entrar', { waitUntil: 'domcontentloaded' })
  await expect(intro(page)).toBeVisible()
  const longest = await page.evaluate(() =>
    Math.max(
      ...document
        .getAnimations()
        .map((animation) =>
          Number(animation.effect?.getComputedTiming().endTime),
        ),
    ),
  )
  expect(longest).toBeGreaterThan(0)
  expect(longest).toBeLessThanOrEqual(1500)
  await expect(intro(page)).toBeHidden({ timeout: 3000 })

  await page.getByRole('link', { name: 'Ver um exemplo' }).click()
  await expect(page).toHaveURL(/\/exemplo$/)
  await expect(intro(page)).toBeHidden()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await expect(intro(page)).toBeHidden()
})

test('a tap skips the intro', async ({ page }) => {
  await page.goto('/entrar', { waitUntil: 'domcontentloaded' })
  await expect(intro(page)).toBeVisible()
  await page.mouse.click(5, 5)
  await expect(intro(page)).toBeHidden({ timeout: 200 })
})

test('with reduced motion there is no intro', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/entrar', { waitUntil: 'domcontentloaded' })
  await expect(intro(page)).toBeHidden()
  expect(
    await page.evaluate(() => sessionStorage.getItem('finder-intro')),
  ).toBeNull()
})
