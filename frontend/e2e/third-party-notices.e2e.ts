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

  // Not a package: what the page reads Dolby Vision with came from it (#3161).
  const ported = libraries.getByRole('listitem').filter({
    has: page.getByRole('heading', { level: 2, name: 'dovi_tool' }),
  })
  await ported.getByText('Licença: LICENSE').click()
  await expect(ported.getByText(/Copyright \(c\) 2026 quietvoid/)).toBeVisible()

  await ac3.getByText('Licença: COPYING.LGPLv2.1').click()
  await expect(
    ac3.getByText(/GNU LESSER GENERAL PUBLIC LICENSE\s+Version 2\.1/),
  ).toBeVisible()
})

// AGPL §13 (#2536): whoever uses the site reaches its source from the credits,
// which also say the tags derived from Wikipedia plots are CC BY-SA.
test('a visitor finds the source code and its licence on the credits', async ({
  page,
}) => {
  await page.goto('/creditos')
  const source = page.getByRole('region', { name: 'Código-fonte' })
  await expect(source.getByText(/AGPL-3\.0/)).toBeVisible()
  await expect(source.getByText(/GPLv3/)).toBeVisible()
  await expect(
    source.getByRole('link', { name: 'Código-fonte no GitHub' }),
  ).toHaveAttribute('href', 'https://github.com/YgorPerez/filmes')
  await expect(
    page
      .getByRole('list', { name: 'Fontes' })
      .getByText(/tags .*CC BY-SA 4\.0/),
  ).toBeVisible()
})

// The playback's sources (#2537): the subtitle sources, DeepL and IntroDB
// are linked with what their terms ask, and IMDb's line is the statement its
// non-commercial datasets' licence asks for.
test('a visitor finds the playback sources and IMDb’s statement on the credits', async ({
  page,
}) => {
  await page.goto('/creditos')
  const sources = page.getByRole('list', { name: 'Fontes' })
  for (const [name, href] of [
    ['OpenSubtitles', 'https://opensubtitles.com'],
    ['Subdl', 'https://subdl.com'],
    ['SubSource', 'https://subsource.net'],
    ['DeepL', 'https://www.deepl.com'],
    ['IntroDB', 'https://introdb.app'],
  ])
    await expect(
      sources.getByRole('heading', { level: 2 }).getByRole('link', {
        name,
        exact: true,
      }),
    ).toHaveAttribute('href', href)
  await expect(sources.getByText(/“traduzida · DeepL”/)).toBeVisible()
  await expect(
    sources.getByText('Subtitles provided by OpenSubtitles.com', {
      exact: true,
    }),
  ).toBeVisible()
  await expect(
    sources.getByText(
      'Contains data from IntroDB (introdb.app), available under the ODbL.',
    ),
  ).toBeVisible()
  await expect(
    sources.getByText(
      'Information courtesy of IMDb (https://www.imdb.com). Used with permission.',
    ),
  ).toBeVisible()
})
