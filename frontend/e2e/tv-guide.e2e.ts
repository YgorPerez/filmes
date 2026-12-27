// Finder na sua TV (#4021): read with no login, and the short address a TV's
// Downloader types.
import { expect, reactHydrated, test } from './support'

test('a visitor reads how to put Finder on a Fire TV', async ({ page }) => {
  await page.goto('/na-tv')
  const fireTv = page.getByRole('link', { name: /^Fire TV/ })
  await reactHydrated(fireTv)
  await fireTv.click()
  await page.getByRole('link', { name: /^Aparece “Fire OS”/ }).click()
  await expect(page).toHaveURL(/\/na-tv\?tv=fire-os$/)
  await expect(
    page.getByRole('heading', { name: 'Fire TV com Fire OS' }),
  ).toBeVisible()
  await expect(page.getByText('finder.temestudo.cloud/apk')).toBeVisible()
  // No title was watched whole on one in the fixture (#4028).
  await expect(page.getByText('Em teste', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(
    page.getByRole('heading', { name: 'Qual é o sistema da sua Fire TV?' }),
  ).toBeVisible()
})

test('the short address leads to the stable APK with no login', async ({
  request,
}) => {
  const answer = await request.get('/apk', { maxRedirects: 0 })
  expect(answer.status()).toBe(302)
  expect(answer.headers()['location']).toBe('/android/estavel/Finder.apk')
  expect(answer.headers()['cache-control']).toBe('no-store')
})
