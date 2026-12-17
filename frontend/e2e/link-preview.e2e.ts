// The link previews (#1994, map #1993): a link-preview bot fetches a Finder page with no session and runs no
// JavaScript, so it reads only the tags the server wrote. Every page carries the site's preview with the default
// card, and the card behind `og:image` is a 1200×630 JPEG.

import { history } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  test,
  writeWatch,
} from './support'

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
    'Nota 8 de 10 · O Farol de Areia (2012) no Histórico de Ulla',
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
