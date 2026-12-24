// The name page (#474), over the build and on the fixture copy: an id out
// of the Catálogo is the name's 404. What the page shows of a director is
// the story's (`src/ui/screens/nome.stories.tsx`), and the people row of
// Explorar's search opens it (`global-search.e2e.ts`). Read only.

import { expect, loginAsBruno, reactHydrated, test } from './support'

test('an id out of the Catálogo is a 404 in Portuguese', async ({ page }) => {
  await loginAsBruno(page)
  const response = await page.goto('/nome/Q0000000')

  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: 'Esse nome não está no Catálogo' }),
  ).toBeVisible()
})

// Helena Prado (Q9000001) directs nine of the fixture's films (#3179).
test('the grid keeps its order in the address, and Back finds it', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/nome/Q9000001')
  const titles = page.getByRole('list', { name: 'Títulos' }).getByRole('link')
  await expect(titles).toHaveCount(9)
  const names = () =>
    titles.evaluateAll((all) => all.map((a) => a.getAttribute('aria-label')))
  const newest = await names()

  const order = page.getByRole('button', { name: /^Ordenar e exibir/ })
  await reactHydrated(order)
  await order.click()
  await page.getByRole('link', { name: 'Mais votados' }).click()
  await expect(page).toHaveURL('/nome/Q9000001?ordem=votos')
  await expect.poll(names).not.toEqual(newest)
  const voted = await names()
  expect(new Set(voted)).toEqual(new Set(newest))

  await titles.first().click()
  await expect(page).toHaveURL(/\/filme\/tt\d+$/)
  await page.goBack()
  await expect(page).toHaveURL('/nome/Q9000001?ordem=votos')
  await expect.poll(names).toEqual(voted)
})

test('a visitor reads the grid, with no mark of anyone', async ({ page }) => {
  await page.goto('/nome/Q9000001')

  const titles = page.getByRole('list', { name: 'Títulos' })
  await expect(titles.getByRole('link')).toHaveCount(9)
  await expect(
    titles.getByRole('link', { name: /sua nota|já vi/i }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('link', { name: /^O que assistir com/ }),
  ).toHaveCount(0)
})
