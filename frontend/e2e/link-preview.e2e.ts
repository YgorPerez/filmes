// The link previews (#1994, map #1993): a link-preview bot fetches a Finder page with no session and runs no
// JavaScript, so it reads only the tags the server wrote. Every page carries the site's preview with the default
// card, and the card behind `og:image` is a 1200×630 JPEG.

import { expect, test } from './support'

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

for (const path of ['/entrar', '/filme/tt9000101'])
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

// The name page (#1996): Rita Lobo (Q9001902) acts in the fixture's films. What its card draws is the platform
// test's (`src/platform/name-card.test.ts`) and the stories'.
test('a bot sees the name card on a name page', async ({
  request,
  baseURL,
}) => {
  const page = await request.get('/nome/Q9001902', {
    headers: { 'User-Agent': 'WhatsApp/2.23.20.0' },
  })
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
