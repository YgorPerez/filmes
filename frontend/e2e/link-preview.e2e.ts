// The link previews (#1994, map #1993): a link-preview bot fetches a Finder page with no session and runs no
// JavaScript, so it reads only the tags the server wrote. Every page carries the site's preview with the default
// card, and the card behind `og:image` is a 1200×630 JPEG.

import {
  favoritesSet,
  listCreate,
  setProfilePublic,
  signIn,
} from '@filmes/engine'
import { engineRun, expect, loginAsBruno, ownName, test } from './support'

/** The `<meta>` of the served HTML, by `property` or `name`. */
const metaOf = (html: string) => {
  const tags = new Map<string, string>()
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/g)) {
    const attrs = Object.fromEntries(
      [...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, key, value]) => [
        key,
        (value ?? '')
          .replaceAll('&quot;', '"')
          .replaceAll('&#x27;', "'")
          .replaceAll('&amp;', '&'),
      ]),
    )
    const key = attrs.property ?? attrs.name
    if (key && attrs.content !== undefined) tags.set(key, attrs.content)
  }
  return tags
}

/** A JPEG's width and height, from its frame header (SOF0 or SOF2). */
const jpegSize = (jpeg: Buffer) => {
  let at = 2
  while (at < jpeg.length) {
    const marker = jpeg.readUInt16BE(at)
    if (marker === 0xffc0 || marker === 0xffc2)
      return {
        width: jpeg.readUInt16BE(at + 7),
        height: jpeg.readUInt16BE(at + 5),
      }
    at += 2 + jpeg.readUInt16BE(at + 2)
  }
  return null
}

for (const path of ['/entrar', '/creditos'])
  test(`a bot sees the default card on ${path}`, async ({
    request,
    baseURL,
  }) => {
    const page = await request.get(path, {
      headers: { 'User-Agent': 'WhatsApp/2.23.20.0' },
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

const BOT = { 'User-Agent': 'WhatsApp/2.23.20.0' }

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

/** A Pessoa with her own Conta, of this run of the test alone: her slug. */
async function signUp(base: string) {
  const name = ownName(base)
  const sub = name.toLowerCase().replace(' ', '.')
  const login = await engineRun((engine) =>
    engine.run(signIn({ sub, email: `${sub}@example.org`, name })),
  )
  if (login.kind !== 'account') throw new Error('no account')
  return { name, slug: login.login.person }
}

/** A Lista of hers with three films. */
const newList = (
  slug: string,
  title: string,
  visibility: 'public' | 'private',
) =>
  engineRun((engine) =>
    engine.run(
      listCreate({
        title,
        ranked: true,
        visibility,
        items: ['tt9000101', 'tt9000102', 'tt9000103'].map((film) => ({
          film,
        })),
      }),
      { owner: slug },
    ),
  )

// A Perfil and a public Lista (#1999): their own cards, read as a visitor.
test("a bot sees a Perfil's and a public Lista's cards", async ({
  request,
  baseURL,
}) => {
  const ana = await signUp('Perfil')
  await engineRun((engine) =>
    engine.run(
      favoritesSet({ person: ana.slug, films: ['tt9000101', 'tt9000102'] }),
      { owner: ana.slug },
    ),
  )
  const list = await newList(ana.slug, ownName('Noites'), 'public')

  for (const [path, title, card] of [
    [`/u/${ana.slug}`, ana.name, `perfil/${ana.slug}`],
    [
      `/u/${ana.slug}/lista/${list.id}`,
      list.title,
      `lista/${ana.slug}/${list.id}`,
    ],
  ] as const) {
    const page = await request.get(path, { headers: BOT })
    expect(page.status()).toBe(200)
    const meta = metaOf(await page.text())
    expect(meta.get('robots')).toBe('noindex')
    expect(meta.get('og:title')).toBe(title)
    expect(meta.get('og:url')).toBe(`${baseURL}${path}`)
    expect(meta.get('og:image:alt')).toBe(
      `${title}: ${meta.get('og:description')}`,
    )
    const image = meta.get('og:image') ?? ''
    expect(image.startsWith(`${baseURL}/cartao/${card}.jpg?v=`)).toBe(true)

    const jpeg = await request.get(image)
    expect(jpeg.status()).toBe(200)
    expect(jpeg.headers()['content-type']).toBe('image/jpeg')
    expect(jpegSize(await jpeg.body())).toEqual({ width: 1200, height: 630 })
  }
})

// A private Lista and a closed Perfil (#1999): the default card, and no word of them.
test('a closed Perfil and a private Lista get the default card and leak nothing', async ({
  request,
  baseURL,
}) => {
  const ana = await signUp('Fechada')
  const title = ownName('Segredo')
  const list = await newList(ana.slug, title, 'private')
  const finder = await (await request.get('/cartao/finder.jpg')).body()

  const hidden = await request.get(`/u/${ana.slug}/lista/${list.id}`, {
    headers: BOT,
  })
  expect(hidden.status()).toBe(404)
  const html = await hidden.text()
  expect(html).not.toContain(title)
  expect(metaOf(html).get('og:image')).toMatch(
    new RegExp(`^${baseURL}/cartao/finder\\.jpg\\?v=`),
  )
  const listCard = await request.get(`/cartao/lista/${ana.slug}/${list.id}.jpg`)
  expect(listCard.headers()['content-type']).toBe('image/jpeg')
  expect((await listCard.body()).equals(finder)).toBe(true)

  await engineRun((engine) =>
    engine.run(setProfilePublic({ person: ana.slug, public: false }), {
      owner: ana.slug,
    }),
  )
  const closed = await request.get(`/u/${ana.slug}`, { headers: BOT })
  expect(closed.status()).toBe(404)
  const closedHtml = await closed.text()
  expect(closedHtml).not.toContain(ana.name)
  expect(metaOf(closedHtml).get('og:image')).toMatch(
    /\/cartao\/finder\.jpg\?v=/,
  )
  const profileCard = await request.get(`/cartao/perfil/${ana.slug}.jpg`)
  expect((await profileCard.body()).equals(finder)).toBe(true)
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
