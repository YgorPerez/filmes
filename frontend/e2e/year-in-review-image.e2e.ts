// The Retrospectiva's share image (#628, map #586): a Dona of each project
// logs in, so her Conta makes her Perfil, and marks a watch of 2025
// through the engine. A visitor with no login opens her Retrospectiva of
// 2025: the link's preview (`og:image`) and "Baixar imagem" point at the
// PNG the server draws, 1200×630 and 1080×1920, of the kind on the page (#3324). A Perfil that does not
// exist has no image.

import type { Page } from '@playwright/test'
import { recommendSession } from '@filmes/engine'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  reactHydrated,
  snap,
  test,
  writeWatch,
} from './support'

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

test(
  'return to the selected empty year and its review control',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAs(page, 'bruno@example.org')
    await page.goto('/pessoas/bruno/estatisticas?ano=1901')
    const link = page.getByRole('link', { name: /Retrospectiva de 1901/ })
    await snap(page, info, 'stats')
    await link.click()
    await expect(
      page.getByRole('heading', { name: /Retrospectiva de 1901/ }),
    ).toBeVisible()
    await snap(page, info, 'review')
    await page
      .getByRole('link', { name: /Estatísticas/ })
      .first()
      .click()
    await expect(link).toBeFocused()
    await expect(page).toHaveURL(/estatisticas\?ano=1901(#|$)/)
  },
)

test('the kind goes along as she changes the year', async ({ page }, info) => {
  test.skip(info.project.name === 'mobile', 'one project writes her watches')
  await addOwner('Xuxu', 'xuxu@example.org')
  await loginAs(page, 'xuxu@example.org')
  await writeWatch('xuxu', { film: 'tt9000101', watched: '2025-03-02' })
  await writeWatch('xuxu', { film: 'tt9000102', watched: '2024-05-04' })
  // Without a kind, everything: an old link opens on it.
  await page.goto('/pessoas/xuxu/retrospectiva/2025')
  const kinds = page.getByRole('navigation', { name: 'O que contar' })
  const years = page.getByRole('navigation', { name: 'Período' })
  await expect(kinds.getByRole('link')).toHaveText([
    'Tudo',
    'Filmes',
    'Séries',
    'Anime',
  ])
  await expect(kinds.getByRole('link', { name: 'Tudo' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await expect(years.getByRole('link')).toHaveText(['2025', '2024'])
  await kinds.getByRole('link', { name: 'Filmes' }).click()
  await expect(page).toHaveURL(/retrospectiva\/2025\?tipo=filmes$/)
  // The address changes before the page does: its links have the kind once
  // the films came.
  await expect(years.getByRole('link', { name: '2024' })).toHaveAttribute(
    'href',
    '/pessoas/xuxu/retrospectiva/2024?tipo=filmes',
  )
  await years.getByRole('link', { name: '2024' }).click()
  await expect(page).toHaveURL(/retrospectiva\/2024\?tipo=filmes$/)
  await expect(
    page.getByRole('heading', { name: 'Sua Retrospectiva de 2024' }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Marcos do ano' })
      .getByRole('link', { name: /Maré Baixa/ }),
  ).toBeVisible()
  await kinds.getByRole('link', { name: 'Séries' }).click()
  await expect(
    page.getByText('Você não tem nenhuma série com data em 2024.'),
  ).toBeVisible()
  await expect(years.getByRole('link', { name: '2025' })).toHaveAttribute(
    'href',
    '/pessoas/xuxu/retrospectiva/2025?tipo=series',
  )
})

test(
  'the whole year is on it, and Back from a title finds the same bar and place',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const dona =
      info.project.name === 'desktop'
        ? { name: 'Tomásia', slug: 'tomasia', email: 'tomasia@example.org' }
        : { name: 'Quitéria', slug: 'quiteria', email: 'quiteria@example.org' }
    await addOwner(dona.name, dona.email)
    await loginAs(page, dona.email)
    for (const watch of [
      { film: 'tt9000101', watched: '2025-03-02', rating: 9 },
      { film: 'tt9000401', watched: '2025-06-09', rating: 10 },
      // The one with a rating of IMDb's.
      { film: 'tt9000104', watched: '2025-06-20', rating: 9 },
      { film: 'tt9271301', watched: '2025-06-02', rating: 8 },
      { film: 'tt9000102', watched: '2025-06-03', rating: 7, private: true },
    ])
      await writeWatch(dona.slug, watch)
    await page.goto(`/pessoas/${dona.slug}/retrospectiva/2025`)
    const year = [
      'As maiores Notas',
      'Marcos do ano',
      'Quando você assistiu',
      'Suas notas',
      'Mês a mês',
      'Quem mais aparece',
      'O que mais aparece',
      'Contra o IMDb',
      'Progresso',
    ]
    const titles = (shown: Page) => shown.locator('main section h2')
    await expect(titles(page)).toHaveText([...year, 'Sessões'])
    await snap(page, info, 'year')

    // Another month and another ring than the ones it opens on.
    const march = page.getByRole('button', { name: 'Março: 1 título' })
    await reactHydrated(march)
    await march.click()
    const ring = page.getByRole('button', { name: /^Trilogia da Fronteira: / })
    await expect(ring).toHaveAttribute('aria-pressed', 'false')
    await ring.click()
    await expect(ring).toHaveAttribute('aria-pressed', 'true')
    const seen = page
      .getByRole('list', { name: /^Trilogia da Fronteira: visto/ })
      .getByRole('link')
      .first()
    await seen.scrollIntoViewIfNeeded()
    const top = () => seen.evaluate((it) => it.getBoundingClientRect().top)
    const before = await top()
    await seen.click()
    await expect(page).toHaveURL(/\/filme\//)
    // The film's page itself, not its skeleton.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Fronteira' }),
    ).toBeVisible()
    await expect(ring).toHaveCount(0)
    await page.goBack()
    await expect(ring).toHaveAttribute('aria-pressed', 'true')
    await expect(march).toHaveAttribute('aria-pressed', 'true')
    await expect
      .poll(async () => Math.abs((await top()) - before))
      .toBeLessThan(4)

    const visitor = await browser.newContext({ viewport: page.viewportSize() })
    try {
      const anonymous = await visitor.newPage()
      await anonymous.goto(`/u/${dona.slug}/retrospectiva/2025`)
      await expect(titles(anonymous)).toHaveText(
        year.map((title) =>
          title
            .replace('você', dona.name)
            .replace('Suas notas', `Notas de ${dona.name}`),
        ),
      )
      await expect(anonymous.getByText('Watchlist')).toHaveCount(0)
      await expect(anonymous.getByText('Maré Baixa')).toHaveCount(0)
      await snap(anonymous, info, 'year-public')
    } finally {
      await visitor.close()
    }
  },
)

test('group review keeps the participating people and empty year', async ({
  page,
}) => {
  await loginAs(page, 'bruno@example.org')
  await page.goto('/estatisticas/grupo?p=bruno,iara&ano=1901')
  const link = page.getByRole('link', { name: /Retrospectiva de 1901/ })
  await link.click()
  await expect(
    page.getByText(/não dividiram nenhuma Sessão em 1901/),
  ).toBeVisible()
  await page
    .getByRole('link', { name: 'Estatísticas do grupo', exact: true })
    .click()
  await expect(link).toBeFocused()
  await expect(page).toHaveURL(/grupo\?p=bruno,iara&ano=1901/)
})

test('a Casa and a group go from one open year to another (#3325)', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'one project writes the Sessions')
  // 2026 opens on December 1st: today is November 20th.
  for (const day of ['2024-05-04', '2025-06-07', '2026-02-03'])
    await engineRun(
      (engine) =>
        engine.run(
          recommendSession({
            household: 'casa-do-bruno',
            attendees: ['bruno', 'iara'],
            count: 1,
          }),
          { owner: 'bruno' },
        ),
      { FILMES_HOJE: day },
    )
  await loginAs(page, 'bruno@example.org')
  const years = page.getByRole('navigation', { name: 'Período' })
  for (const address of [
    (year: number) => `/casas/casa-do-bruno/retrospectiva/${year}`,
    (year: number) => `/estatisticas/retrospectiva/${year}?p=bruno,iara`,
  ]) {
    await page.goto(address(2025))
    await expect(years.getByRole('link')).toHaveText(['2025', '2024'])
    await years.getByRole('link', { name: '2024' }).click()
    await expect(page).toHaveURL(address(2024))
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Retrospectiva de 2024',
    )
    await expect(years.getByRole('link', { name: '2024' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    // The way back is to the year she is in.
    await expect(
      page.getByRole('link', { name: /^(Casa|Estatísticas do grupo)$/ }),
    ).toHaveAttribute('href', /ano=2024/)
  }
})

test(
  'a member returns to the Casa year even without sessions',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAs(page, 'bruno@example.org')
    await page.goto('/casas/casa-do-bruno?ano=1901')
    const link = page.getByRole('link', { name: /Retrospectiva de 1901/ })
    await snap(page, info, 'household')
    await expect(link).toBeVisible()
    await link.click()
    await expect(
      page.getByText(/Nenhuma Sessão saiu desta Casa em 1901/i),
    ).toBeVisible()
    await expect(page.getByText(/Só quem tem acesso à Casa/)).toBeVisible()
    await snap(page, info, 'household-review')
    await page.getByRole('link', { name: 'Casa', exact: true }).click()
    await expect(link).toBeFocused()
    await expect(page).toHaveURL(/casa-do-bruno\?ano=1901/)
  },
)

test(
  'a visitor gets the Retrospectiva as an image to share',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const dona = donaOf(info.project.name)
    await addOwner(dona.name, dona.email)
    await loginAs(page, dona.email)
    await writeDiary(dona.slug)
    await writeWatch(dona.slug, {
      film: 'tt9000102',
      watched: '2025-03-03',
      private: true,
      rating: 10,
    })
    await page.goto('/pessoas/' + dona.slug + '/estatisticas?ano=2025')
    await page.getByRole('link', { name: /Retrospectiva de 2025/ }).click()
    // Her year's own story, over the charts of her Estatísticas (#3196).
    await expect(
      page.getByRole('region', { name: 'As maiores Notas' }),
    ).toBeVisible()
    await expect(
      page
        .getByRole('region', { name: 'Quando você assistiu' })
        .getByRole('button', { name: /^Março/ }),
    ).toHaveAttribute('aria-pressed', 'true')
    await snap(page, info, 'private')

    const visitor = await browser.newContext({
      viewport: page.viewportSize(),
      isMobile: info.project.name === 'mobile',
    })
    const anonymous = await visitor.newPage()
    try {
      const review = `/u/${dona.slug}/retrospectiva/2025`
      expect((await anonymous.goto(review))?.status()).toBe(200)
      await snap(anonymous, info, 'shared')
      await checkPublicImage(anonymous, review, dona.name)
      await anonymous.goto('/u/' + dona.slug + '/retrospectiva/1901?tipo=tudo')
      await anonymous
        .getByRole('link', { name: 'Estatísticas', exact: true })
        .click()
      await expect(
        anonymous.getByRole('link', { name: /Retrospectiva de 1901/ }),
      ).toBeFocused()
      await expect(anonymous).toHaveURL(/estatisticas\?ano=1901(#|$)/)
      const denied = await page.request.get(
        '/casas/casa-do-bruno/retrospectiva/1901',
      )
      expect(denied.status()).toBe(404)
      // Nor a group she is not in; and a visitor is sent to log in (#3325).
      const group = '/estatisticas/retrospectiva/2025?p=bruno,iara'
      expect((await page.request.get(group)).status()).toBe(404)
      for (const address of [
        '/casas/casa-do-bruno/retrospectiva/2025',
        group,
      ]) {
        await anonymous.goto(address)
        await expect(anonymous).toHaveURL(/\/entrar/)
      }
    } finally {
      await visitor.close()
    }
  },
)

async function checkPublicImage(anonymous: Page, review: string, name: string) {
  const preview = await anonymous
    .locator('meta[property="og:image"]')
    .getAttribute('content')
  expect(preview).toMatch(new RegExp(`${review}/imagem\\.png$`))
  // The same tags as every card (#2000), over its own PNG.
  const tag = (key: string) =>
    anonymous.locator(`meta[property="${key}"]`).getAttribute('content')
  const title = `Retrospectiva de 2025 de ${name}`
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

  // Another kind has its own image and preview (#3324), empty or not.
  for (const [word, told] of [
    ['filmes', /^1 filme( e \d+ horas?)? em 2025, no Finder$/],
    ['series', /^Nenhuma série em 2025, no Finder$/],
    ['anime', /^Nenhum anime em 2025, no Finder$/],
  ] as const) {
    await anonymous.goto(`${review}?tipo=${word}`)
    expect(await tag('og:image')).toMatch(
      new RegExp(`${review}/imagem\\.png\\?tipo=${word}$`),
    )
    expect(await tag('og:url')).toMatch(new RegExp(`${review}\\?tipo=${word}$`))
    expect(await tag('og:description')).toMatch(told)
    for (const [query, size] of [
      [`tipo=${word}`, { width: 1200, height: 630 }],
      [`formato=story&tipo=${word}`, { width: 1080, height: 1920 }],
    ] as const) {
      const image = await anonymous.request.get(`${review}/imagem.png?${query}`)
      expect(image.status()).toBe(200)
      expect(sizeOf(await image.body())).toEqual(size)
    }
  }
  await anonymous.goto(`${review}?tipo=filmes`)
  await expect(download).toHaveAttribute(
    'href',
    `${review}/imagem.png?formato=story&tipo=filmes`,
  )

  const nobody = await anonymous.request.get(
    '/u/ninguem/retrospectiva/2025/imagem.png',
  )
  expect(nobody.status()).toBe(404)
}
