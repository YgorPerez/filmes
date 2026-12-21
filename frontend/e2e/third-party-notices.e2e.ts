// The third-party notices (#2591): the libraries the player loads only when a
// file needs them, linked from the credits, each with its license word for
// word; the FFmpeg build links to its exact source and recipe.
import { expect, reactHydrated, test } from './support'

test('a visitor reads the media libraries’ licenses from the credits', async ({
  page,
}) => {
  await page.goto('/creditos')
  const link = page.getByRole('link', {
    name: 'Bibliotecas de terceiros e as licenças delas',
  })
  await reactHydrated(link)
  await link.click()
  await expect(page).toHaveURL(/\/creditos\/bibliotecas$/)
  await expect(
    page.getByRole('heading', { name: 'Bibliotecas de terceiros' }),
  ).toBeVisible()

  const libraries = page.getByRole('list', { name: 'Bibliotecas' })
  await expect(
    libraries.getByRole('heading', { level: 2, name: /^mediabunny / }),
  ).toBeVisible()
  const ac3 = page.getByRole('list', { name: 'Inclui: @mediabunny/ac3' })
  await expect(
    ac3.getByRole('heading', { level: 3, name: /^FFmpeg/ }),
  ).toBeVisible()
  await expect(
    ac3.getByRole('link', { name: /^Código-fonte exato: FFmpeg 60a2818f/ }),
  ).toHaveAttribute(
    'href',
    'https://github.com/FFmpeg/FFmpeg/tree/60a2818f76dcd1fee3155b1791304af104a0fc1b',
  )
  await expect(
    ac3.getByRole('link', { name: 'Receita do build (configure e emcc)' }),
  ).toHaveAttribute(
    'href',
    /packages\/ac3\/README\.md#building-and-development$/,
  )

  // WebTorrent's prebuilt bundle carries its dependencies: each is listed.
  await expect(
    page
      .getByRole('list', { name: 'Inclui: webtorrent' })
      .getByRole('heading', { level: 3, name: /^bittorrent-protocol / }),
  ).toBeVisible()

  await ac3.getByText('Licença: COPYING.LGPLv2.1').click()
  await expect(
    ac3.getByText(/GNU LESSER GENERAL PUBLIC LICENSE\s+Version 2\.1/),
  ).toBeVisible()
})
