// The name page (#474), over the build and on the fixture copy: an id out
// of the Catálogo is the name's 404. What the page shows of a director is
// the component's (`src/ui/name-page.test.tsx`), and the people row of
// Explorar's search opens it (`global-search.e2e.ts`). Read only.

import { expect, loginAsBruno, test } from './support'

test('an id out of the Catálogo is a 404 in Portuguese', async ({ page }) => {
  await loginAsBruno(page)
  const response = await page.goto('/nome/Q0000000')

  expect(response?.status()).toBe(404)
  await expect(
    page.getByRole('heading', { name: 'Esse nome não está no Catálogo' }),
  ).toBeVisible()
})
