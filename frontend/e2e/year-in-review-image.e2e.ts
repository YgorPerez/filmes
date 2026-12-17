// The Retrospectiva's share image (#628, map #586): a Dona of each project
// logs in, so her Conta makes her Perfil, and marks a watch of 2025
// through the engine. A visitor with no login opens her Retrospectiva of
// 2025: the link's preview (`og:image`) and "Baixar imagem" point at the
// PNG the server draws, 1200×630 and 1080×1920. A Perfil that does not
// exist has no image.

import { addOwner, expect, loginAs, test, writeWatch } from './support'

/** The Dona of the project: her name, slug and e-mail. */
const donaOf = (project: string) =>
  project === 'desktop'
    ? { name: 'Yasmin', slug: 'yasmin', email: 'yasmin@example.org' }
    : { name: 'Zuleica', slug: 'zuleica', email: 'zuleica@example.org' }

/** Her watch of 2025, once: a retry finds it there. */
const writeDiary = (slug: string) =>
  writeWatch(slug, { film: 'tt9000101', watched: '2025-03-02', rating: 9 })

/** A PNG's width and height, from its IHDR. */
const sizeOf = (png: Buffer) => ({
  width: png.readUInt32BE(16),
  height: png.readUInt32BE(20),
})

test('a visitor gets the Retrospectiva as an image to share', async ({
  page,
  browser,
}, info) => {
  const dona = donaOf(info.project.name)
  await addOwner(dona.name, dona.email)
  await loginAs(page, dona.email)
  await writeDiary(dona.slug)

  const visitor = await browser.newContext({
    viewport: page.viewportSize(),
    isMobile: info.project.name === 'mobile',
  })
  const anonymous = await visitor.newPage()
  try {
    const review = `/u/${dona.slug}/retrospectiva/2025`
    expect((await anonymous.goto(review))?.status()).toBe(200)
    const preview = await anonymous
      .locator('meta[property="og:image"]')
      .getAttribute('content')
    expect(preview).toMatch(new RegExp(`${review}/imagem\\.png$`))
    // The same tags as every card (#2000), over its own PNG.
    const tag = (key: string) =>
      anonymous.locator(`meta[property="${key}"]`).getAttribute('content')
    const title = `Retrospectiva de 2025 de ${dona.name}`
    expect(await tag('og:title')).toBe(title)
    const description = (await tag('og:description')) ?? ''
    expect(description).toMatch(/^1 filme( e \d+ horas?)? em 2025, no Finder$/)
    expect(await tag('og:url')).toMatch(new RegExp(`^https?://[^/]+${review}$`))
    expect(await tag('og:image:alt')).toBe(`${title}: ${description}`)
    expect(await tag('og:image:type')).toBe('image/png')
    expect(await tag('og:image:width')).toBe('1200')
    const download = anonymous.getByRole('link', { name: 'Baixar imagem' })
    await expect(download).toHaveAttribute(
      'href',
      `${review}/imagem.png?formato=story`,
    )
    await expect(
      anonymous.getByRole('button', { name: 'Compartilhar' }),
    ).toBeVisible()

    for (const [address, size] of [
      [`${review}/imagem.png`, { width: 1200, height: 630 }],
      [`${review}/imagem.png?formato=story`, { width: 1080, height: 1920 }],
    ] as const) {
      const image = await anonymous.request.get(address)
      expect(image.status()).toBe(200)
      expect(image.headers()['content-type']).toBe('image/png')
      expect(sizeOf(await image.body())).toEqual(size)
    }

    const nobody = await anonymous.request.get(
      '/u/ninguem/retrospectiva/2025/imagem.png',
    )
    expect(nobody.status()).toBe(404)
  } finally {
    await visitor.close()
  }
})
