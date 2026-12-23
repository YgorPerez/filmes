// The link previews (#1994, map #1993): a link-preview bot fetches a Finder page with no session and runs no
// JavaScript, so it reads only the tags the server wrote. Every page carries the site's preview with the default
// card, and the card behind `og:image` is a 1200×630 JPEG.

import {
  favoritesSet,
  history,
  listCreate,
  setProfilePublic,
  signIn,
} from '@filmes/engine'
import { BOT, jpegSize, metaOf } from './link-preview-tags'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  ownName,
  test,
  writeWatch,
} from './support'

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

// A watch of her Histórico, the old Diário entry (#2000): "Ulla viu X" with her Nota, never what she wrote; her "só eu"
// watch is a 404 with the default card. What the card draws is the platform test's (`src/platform/history-card.test.ts`).
test('a bot sees the card of a public watch, and the default card of a "só eu" one', async ({
  page,
  request,
  baseURL,
}) => {
  await addOwner('Ulla', 'ulla@example.org')
  await loginAs(page, 'ulla@example.org')
  await writeWatch('ulla', {
    film: 'tt9000101',
    watched: '2026-11-15',
    rating: 8,
    text: 'O farol apaga no fim.',
  })
  await writeWatch('ulla', { film: 'tt9000501', rating: 2, private: true })
  const { items } = await engineRun((engine) =>
    engine.run(history({ person: 'ulla', viewer: 'ulla', limit: 100 })),
  )
  const pathOf = (film: string) =>
    `/u/ulla/historico/${encodeURIComponent(items.find((w) => w.film === film)?.id ?? '')}`

  const open = await request.get(pathOf('tt9000101'), { headers: BOT })
  expect(open.status()).toBe(200)
  const html = await open.text()
  const meta = metaOf(html)
  expect(meta.get('og:title')).toBe('Ulla viu O Farol de Areia')
  const description = meta.get('og:description') ?? ''
  expect(description).toBe(
    '4 de 5 estrelas · O Farol de Areia (2012) no Histórico de Ulla',
  )
  expect(meta.get('og:url')).toBe(`${baseURL}${pathOf('tt9000101')}`)
  expect(meta.get('og:image:alt')).toBe(
    `Ulla viu O Farol de Areia: ${description}`,
  )
  expect(meta.get('robots')).toBe('noindex')
  expect(html).toContain('<title>Ulla viu O Farol de Areia · Finder</title>')
  expect([...meta.values()].join(' ')).not.toContain('farol apaga')
  const image = meta.get('og:image') ?? ''
  expect(image).toMatch(
    new RegExp(
      `^${baseURL}/cartao/historico\\.jpg\\?pessoa=ulla&id=.+&v=\\w+$`,
    ),
  )
  const card = await request.get(image)
  expect(card.status()).toBe(200)
  expect(card.headers()['content-type']).toBe('image/jpeg')
  expect(jpegSize(await card.body())).toEqual({ width: 1200, height: 630 })

  const hidden = await request.get(pathOf('tt9000501'), { headers: BOT })
  expect(hidden.status()).toBe(404)
  const fallback = metaOf(await hidden.text())
  expect(fallback.get('og:image')).toMatch(/\/cartao\/finder\.jpg\?v=/)
  expect(fallback.get('og:title')).toBeUndefined()
})

// A page behind login (#2058): a person with no session is sent to `/entrar`; a link-preview bot reads the site's
// default card instead, kept out of the index.
test('a bot sees the default card on a private page, and a person is sent to log in', async ({
  request,
  baseURL,
}) => {
  const page = await request.get('/sessoes', {
    headers: BOT,
    maxRedirects: 0,
  })
  expect(page.status()).toBe(200)
  expect(page.headers()['cache-control']).toBe('private, no-store')
  const meta = metaOf(await page.text())
  expect(meta.get('og:title')).toBe('Finder')
  expect(meta.get('description')).toMatch(/^O Finder escolhe/)
  expect(meta.get('og:url')).toBe(`${baseURL}/sessoes`)
  expect(meta.get('robots')).toBe('noindex')
  expect(meta.get('og:image')).toMatch(
    new RegExp(`^${baseURL}/cartao/finder\\.jpg\\?v=\\w+$`),
  )

  const person = await request.get('/sessoes', {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
    },
    maxRedirects: 0,
  })
  expect(person.status()).toBe(307)
  expect(new URL(person.headers().location ?? '', baseURL).pathname).toBe(
    '/entrar',
  )
})

// Explorar (#2064, map #2059): its own card, the first posters of the page as a visitor reads it, and words that
// follow the filters; another filter is another card.
test("a bot sees Explorar's card, which follows its filters", async ({
  request,
  baseURL,
}) => {
  const images: string[] = []
  for (const [path, title] of [
    ['/explorar', 'Explorar o Catálogo'],
    ['/explorar?genero=Horror', 'Terror no Finder'],
  ] as const) {
    const page = await request.get(path, { headers: BOT })
    expect(page.status()).toBe(200)
    const meta = metaOf(await page.text())
    expect(meta.get('robots')).toBeUndefined()
    expect(meta.get('og:title')).toBe(title)
    expect(meta.get('og:description')).toBeTruthy()
    expect(meta.get('og:url')).toBe(`${baseURL}${path}`)
    expect(meta.get('og:image:type')).toBe('image/jpeg')
    expect(meta.get('og:image:alt')).toBe(
      `${title}: ${meta.get('og:description')}`,
    )
    const image = meta.get('og:image') ?? ''
    expect(image.startsWith(`${baseURL}/cartao/explorar.jpg?`)).toBe(true)
    expect(image).toMatch(/[?&]v=\w+$/)
    images.push(image)

    const card = await request.get(image)
    expect(card.status()).toBe(200)
    expect(card.headers()['content-type']).toBe('image/jpeg')
    expect(card.headers()['cache-control']).toMatch(/^public, max-age=\d+$/)
    expect(jpegSize(await card.body())).toEqual({ width: 1200, height: 630 })
  }
  const [plain, horror] = images.map((image) => new URL(image))
  expect(horror?.searchParams.get('genero')).toBe('Horror')
  expect(horror?.searchParams.get('v')).not.toBe(plain?.searchParams.get('v'))
})

// The Lançamentos (#2065, map #2059): their own card, "Nos cinemas agora" over the first posters in cinemas, read as
// a visitor reads the page.
test("a bot sees the Lançamentos' card of what is in cinemas", async ({
  request,
  baseURL,
}) => {
  const page = await request.get('/lancamentos', { headers: BOT })
  expect(page.status()).toBe(200)
  const meta = metaOf(await page.text())
  expect(meta.get('robots')).toBeUndefined()
  expect(meta.get('og:title')).toBe('Nos cinemas agora')
  expect(meta.get('og:description')).toBeTruthy()
  expect(meta.get('og:url')).toBe(`${baseURL}/explorar?destaque=lancamentos`)
  expect(meta.get('og:image:type')).toBe('image/jpeg')
  expect(meta.get('og:image:alt')).toBe(
    `Nos cinemas agora: ${meta.get('og:description')}`,
  )
  const image = meta.get('og:image') ?? ''
  expect(image).toMatch(
    new RegExp(`^${baseURL}/cartao/lancamentos\\.jpg\\?v=\\w+$`),
  )

  const card = await request.get(image)
  expect(card.status()).toBe(200)
  expect(card.headers()['content-type']).toBe('image/jpeg')
  // A day at its v once every poster came; the e2e has no TMDB, so a minute.
  expect(card.headers()['cache-control']).toMatch(/^public, max-age=\d+$/)
  const jpeg = await card.body()
  expect(jpegSize(jpeg)).toEqual({ width: 1200, height: 630 })
  // The posters, not the default card.
  const fallback = await request.get('/cartao/finder.jpg')
  expect(jpeg.equals(await fallback.body())).toBe(false)
})
