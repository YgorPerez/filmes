// The link previews (#1994, map #1993): a link-preview bot fetches a Finder page with no session and runs no
// JavaScript, so it reads only the tags the server wrote. Every page carries the site's preview with the default
// card, and the card behind `og:image` is a 1200×630 JPEG.

import { jpegSize, metaOf } from './link-preview-tags'
import { expect, test } from './support'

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
