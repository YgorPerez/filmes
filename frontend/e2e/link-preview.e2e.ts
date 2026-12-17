// The link previews (#1994, map #1993): a link-preview bot fetches a Finder page with no session and runs no
// JavaScript, so it reads only the tags the server wrote. Every page carries the site's preview with the default
// card, and the card behind `og:image` is a 1200×630 JPEG.

import { BOT, jpegSize, metaOf } from './link-preview-tags'
import { expect, loginAsBruno, test } from './support'

for (const path of ['/entrar', '/creditos'])
  test(`a bot sees the default card on ${path}`, async ({
    request,
    baseURL,
  }) => {
    const page = await request.get(path, {
      headers: BOT,
    })
    expect(page.status()).toBe(200)
    const meta = metaOf(await page.text())

    expect(meta.get('og:site_name')).toBe('Finder')
    expect(meta.get('og:locale')).toBe('pt_BR')
    expect(meta.get('og:type')).toBe('website')
    expect(meta.get('twitter:card')).toBe('summary_large_image')
    expect(meta.get('description')).toMatch(/^O Finder escolhe/)
    expect(meta.get('og:url')).toBe(`${baseURL}${path}`)
    expect(meta.get('og:image:type')).toBe('image/jpeg')
    expect(meta.get('og:image:alt')).toMatch(/^Finder: /)
    const image = meta.get('og:image') ?? ''
    expect(image).toMatch(
      new RegExp(`^${baseURL}/cartao/finder\\.jpg\\?v=\\w+$`),
    )

    const card = await request.get(image)
    expect(card.status()).toBe(200)
    expect(card.headers()['content-type']).toBe('image/jpeg')
    expect(card.headers()['cache-control']).toBe('public, max-age=86400')
    const jpeg = await card.body()
    expect(jpegSize(jpeg)).toEqual({ width: 1200, height: 630 })
    expect(jpeg.length).toBeLessThan(300_000)
  })

// A film's and a series' page (#1995): the title's own card, with only the Catálogo in it.
for (const [path, kind, title] of [
  ['/filme/tt9000101', 'filme', 'O Farol de Areia'],
  ['/serie/tt9050701', 'serie', 'Vila Serena'],
] as const)
  test(`a bot sees the title's card on ${path}`, async ({
    request,
    baseURL,
  }) => {
    const page = await request.get(path, { headers: BOT })
    expect(page.status()).toBe(200)
    const meta = metaOf(await page.text())

    expect(meta.get('robots')).toBe('noindex')
    expect(meta.get('og:title')).toBe(title)
    expect(meta.get('og:description')).toBeTruthy()
    expect(meta.get('og:url')).toBe(`${baseURL}${path}`)
    expect(meta.get('og:image:alt')).toBe(
      `${title}: ${meta.get('og:description')}`,
    )
    const image = meta.get('og:image') ?? ''
    expect(image).toMatch(
      new RegExp(`^${baseURL}/cartao/${kind}/tt\\d+\\.jpg\\?v=\\w+$`),
    )

    const card = await request.get(image)
    expect(card.status()).toBe(200)
    expect(card.headers()['content-type']).toBe('image/jpeg')
    expect(jpegSize(await card.body())).toEqual({ width: 1200, height: 630 })
  })

test('a logged-in Pessoa shares the same film preview as a visitor', async ({
  page,
  request,
}) => {
  const path = '/filme/tt9000101'
  const visitor = metaOf(await (await request.get(path)).text())
  await loginAsBruno(page)
  const owner = metaOf(await (await page.request.get(path)).text())
  for (const key of [
    'og:title',
    'og:description',
    'og:url',
    'og:image',
    'og:image:alt',
  ])
    expect(owner.get(key)).toBe(visitor.get(key))
})

test("the login that comes back to a film shows the film's card", async ({
  request,
}) => {
  const page = await request.get(
    `/entrar?voltar=${encodeURIComponent('/filme/tt9000101')}`,
    { headers: BOT },
  )
  const meta = metaOf(await page.text())
  expect(meta.get('og:title')).toBe('O Farol de Areia')
  expect(meta.get('og:image')).toMatch(/\/cartao\/filme\/tt9000101\.jpg\?v=/)
})

// The name page (#1996): Rita Lobo (Q9001902) acts in the fixture's films. What its card draws is the platform
// test's (`src/platform/name-card.test.ts`) and the stories'.
test('a bot sees the name card on a name page', async ({
  request,
  baseURL,
}) => {
  const page = await request.get('/nome/Q9001902', { headers: BOT })
  expect(page.status()).toBe(200)
  const meta = metaOf(await page.text())

  expect(meta.get('og:title')).toBe('Rita Lobo')
  const description = meta.get('og:description') ?? ''
  expect(description).toMatch(/^No elenco de .+ · \d+ filmes$/)
  expect(meta.get('description')).toBe(description)
  expect(meta.get('og:url')).toBe(`${baseURL}/nome/Q9001902`)
  expect(meta.get('og:image:alt')).toBe(`Rita Lobo: ${description}`)
  expect(meta.get('og:image:type')).toBe('image/jpeg')
  expect(meta.get('robots')).toBe('noindex')
  const image = meta.get('og:image') ?? ''
  expect(image).toMatch(
    new RegExp(`^${baseURL}/cartao/nome/Q9001902\\.jpg\\?v=\\w+$`),
  )

  const card = await request.get(image)
  expect(card.status()).toBe(200)
  expect(card.headers()['content-type']).toBe('image/jpeg')
  const jpeg = await card.body()
  expect(jpegSize(jpeg)).toEqual({ width: 1200, height: 630 })
  expect(jpeg.length).toBeLessThan(300_000)
})
