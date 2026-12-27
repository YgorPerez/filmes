// The Lançamentos (#641), over the build and the fixture's TMDB recordings
// (`lancamentos-*-BR` and `estreias-tv-*`, Today 2026-11-20): Pequenos Milagres in cinemas,
// Deserto Branco coming, Ventania outside the Catálogo, and Guardiões: Hora
// Final, the most popular, in cinemas by its Brazilian date (#1971); and the
// shows (#4084): Luzes do Porto, out on Netflix, A Casa do Penhasco, coming on
// no service, and Feira Livre, outside the Catálogo; and the fourth season of
// Vila Serena, coming (#4085), and of Estação Norte the second, for Vera alone.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import {
  expect,
  addOwner,
  loginAs,
  loginAsBruno,
  openVia,
  reactHydrated,
  snap,
  tab,
  test,
  googleLogin,
} from './support'

// Lançamentos is a Destaque of Explorar (#2715): an old link leads there
// (301) with its filters, and Chegou's too.
test('an old /lancamentos or /chegou link moves to Explorar with the Destaque', async ({
  request,
}) => {
  const releases = await request.get('/lancamentos?onde=cinema&ordem=data', {
    maxRedirects: 0,
  })
  expect(releases.status()).toBe(301)
  expect(releases.headers().location).toBe(
    '/explorar?destaque=lancamentos&onde=cinema&ordem=data',
  )
  const arrivals = await request.get('/chegou', { maxRedirects: 0 })
  expect([301, 307]).toContain(arrivals.status())
})

test('Lançamentos: from Explorar to a release’s film page', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await openVia(page, 'Explorar', 'Lançamentos')

  await expect(page).toHaveURL(/\/explorar\?destaque=lancamentos$/)
  await expect(
    page
      .getByRole('navigation', { name: 'Destaques' })
      .getByRole('link', { name: 'Lançamentos' }),
  ).toHaveAttribute('aria-current', 'page')
  const now = page.getByRole('region', { name: 'Já estreou' })
  // The most popular first, with its original title under the title.
  await expect(now.getByRole('listitem').first()).toContainText(
    'Guardiões: Hora Final',
  )
  await expect(now.getByText('Guardians: Final Hour')).toBeVisible()
  await expect(
    now.getByRole('link', { name: 'Ventania no TMDB' }),
  ).toBeVisible()
  await expect(
    page
      .getByRole('region', { name: 'Chegando' })
      .getByRole('link', { name: /^Deserto Branco/ }),
  ).toBeVisible()
  const release = now.getByRole('link', {
    name: /^Pequenos Milagres/,
  })
  await expect(release.getByText('Small Miracles')).toBeVisible()
  await expect(release.getByText('12 nov')).toBeVisible()
  await snap(page, info, 'lancamentos')

  const search = page.getByRole('searchbox', { name: /Buscar pelo título/ })
  await reactHydrated(search)
  for (const query of ['guardioes', 'FINAL HOUR']) {
    await search.fill(query)
    await expect(now.getByRole('listitem')).toHaveCount(1)
    await expect(now.getByText('Guardians: Final Hour')).toBeVisible()
    await expect(page.getByText('Deserto Branco', { exact: true })).toHaveCount(
      0,
    )
  }
  await snap(page, info, 'lancamentos-busca')
  await search.fill('inexistente')
  await expect(page.getByText(/Nenhum lançamento encontrado/)).toBeVisible()
  await search.clear()
  await expect(
    now.getByRole('link', { name: 'Ventania no TMDB' }),
  ).toBeVisible()

  // The order is in Ordenar, beside the search (#2942).
  const order = page.getByRole('button', {
    name: 'Ordenar e exibir: Popularidade',
  })
  const byPredicted = page
    .getByRole('dialog', { name: 'Ordenar e exibir' })
    .getByRole('link', { name: 'Nota prevista' })
  await reactHydrated(order)
  await expect(async () => {
    if (!(await byPredicted.isVisible())) await order.click()
    await expect(byPredicted).toBeVisible({ timeout: 1000 })
  }).toPass()
  await byPredicted.click()
  await expect(page).toHaveURL(/\/explorar\?destaque=lancamentos&ordem=nota$/)
  await snap(page, info, 'lancamentos-nota')

  await release.click()
  await page
    .getByRole('dialog')
    .getByRole('link', { name: 'Abrir página' })
    .click()
  await expect(page).toHaveURL(/\/filme\/tt9000601$/)
})

// The Lançamentos open to a visitor (#2062, map #2059): Já estreou and
// Chegando by popularity or by date, in the outside shell, with no Nota
// prevista and nothing of Bruno; Entrar comes back to the same query. Her
// page may be kept 10 minutes and is indexable; Bruno's stays private.
test('a visitor reads the Lançamentos, and Entrar brings her back', async ({
  page,
}, info) => {
  const response = await page.goto('/lancamentos')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['cache-control']).toBe('public, max-age=600')
  expect(response?.headers()['x-robots-tag']).toBeUndefined()
  const html = await response!.text()
  expect(html).not.toMatch(/noindex/)
  expect(html).not.toMatch(/bruno/i)

  const now = page.getByRole('region', { name: 'Já estreou' })
  await expect(now.getByRole('listitem').first()).toContainText(
    'Guardiões: Hora Final',
  )
  await expect(
    page
      .getByRole('region', { name: 'Chegando' })
      .getByRole('link', { name: /^Deserto Branco/ }),
  ).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(
    0,
  )
  await expect(page.locator('a', { hasText: 'Nota prevista' })).toHaveCount(0)
  await expect(page.locator('a', { hasText: 'Na minha lista' })).toHaveCount(0)
  await snap(page, info, 'lancamentos-visitante')

  // What reads a Pessoa leaves her address; the date order stays.
  await page.goto('/lancamentos?ordem=nota&visto=sim')
  await expect(page).toHaveURL(/\/explorar\?destaque=lancamentos$/)
  // Nos cinemas alone, the "Ver todos" of her Hoje's row, stays.
  await page.goto('/lancamentos?onde=cinema')
  await expect(page).toHaveURL(/\/explorar\?destaque=lancamentos&onde=cinema$/)
  await expect(
    page
      .getByRole('region', { name: 'Nos cinemas' })
      .getByRole('listitem')
      .first(),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: /^Deserto Branco/ })).toHaveCount(
    0,
  )
  await page.goto('/lancamentos?ordem=data')
  await expect(now.getByRole('listitem').first()).toContainText(
    'Pequenos Milagres',
  )

  const signIn = page.getByRole('link', { name: 'Entrar' })
  await expect(signIn).toHaveAttribute(
    'href',
    '/entrar?voltar=%2Fexplorar%3Fdestaque%3Dlancamentos%26ordem%3Ddata',
  )
  await signIn.click()
  await expect(page).toHaveURL(
    /\/entrar\?voltar=%2Fexplorar%3Fdestaque%3Dlancamentos%26ordem%3Ddata$/,
  )
  await googleLogin(page, 'bruno@example.org')
  await expect(page).toHaveURL(/\/explorar\?destaque=lancamentos&ordem=data$/)
  await expect(tab(page, 'Explorar')).toBeVisible()

  const owner = await page.goto('/lancamentos')
  expect(owner?.headers()['cache-control']).toBe('private, no-store')
})

// The kinds of Explorar over the Lançamentos (#4084), in the address.
test(
  'Filmes, Séries and Anime cut the Lançamentos, and a show opens its sheet',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/lancamentos')
    const opened = page.getByRole('region', { name: 'Já estreou' })
    const coming = page.getByRole('region', { name: 'Chegando' })
    const show = opened.getByRole('link', { name: /^Luzes do Porto/ })
    await expect(show).toHaveAccessibleName(/15 nov, Netflix$/)
    await expect(show.getByText('Netflix')).toBeVisible()
    await expect(
      opened.getByRole('link', { name: /^Pequenos Milagres/ }),
    ).toHaveAccessibleName(/Cinema$/)
    await expect(
      coming
        .getByRole('link', { name: /^A Casa do Penhasco/ })
        .getByText('Série'),
    ).toBeVisible()
    await expect(
      coming.getByRole('link', { name: 'Feira Livre no TMDB' }),
    ).toHaveAttribute('href', 'https://www.themoviedb.org/tv/65002')
    await snap(page, info, 'lancamentos-tudo')

    const kinds = page.getByRole('navigation', { name: 'Tipo de título' })
    const shows = kinds.getByRole('link', { name: /^Séries/ })
    await reactHydrated(shows)
    await shows.click()
    await expect(page).toHaveURL(/destaque=lancamentos&tipo=serie$/)
    await expect(opened.getByRole('listitem')).toHaveCount(1)
    await expect(coming.getByRole('listitem')).toHaveCount(3)
    await snap(page, info, 'lancamentos-series')
    // Another tap takes the shows out: films alone are in the cinemas.
    await shows.click()
    await expect(page).toHaveURL(/destaque=lancamentos&sem-tipo=serie$/)
    const cinemas = page.getByRole('region', { name: 'Nos cinemas' })
    await expect(cinemas.getByRole('listitem')).toHaveCount(3)
    await expect(opened).toHaveCount(0)
    await snap(page, info, 'lancamentos-filmes')
    await page.reload()
    await expect(cinemas.getByRole('listitem')).toHaveCount(3)

    await page.goto('/lancamentos?tipo=serie')
    await expect(page).toHaveURL(/destaque=lancamentos&tipo=serie$/)
    await reactHydrated(show)
    await show.click()
    const sheet = page.getByRole('dialog', { name: 'Série' })
    await expect(sheet.getByText('Luzes do Porto').first()).toBeVisible()
    await sheet.getByRole('link', { name: 'Abrir página' }).click()
    await expect(page).toHaveURL(/\/serie\/tt9408201$/)
  },
)

// A new season (#4085) is its show's cover, with the season's number.
test(
  'a new season opens its show at that season, in the sheet and on the page',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/lancamentos?tipo=serie')
    await expect(
      page.getByRole('link', { name: /^Estação Norte/ }),
    ).toHaveCount(0)
    const cover = page
      .getByRole('region', { name: 'Chegando' })
      .getByRole('link', { name: /^Vila Serena/ })
    await expect(cover).toHaveAccessibleName(/3 dez, Temporada 4$/)
    await expect(cover).toHaveAttribute('href', '/serie/tt9050701?temporada=4')
    await reactHydrated(cover)
    await cover.scrollIntoViewIfNeeded()
    await snap(page, info, 'lancamentos-temporada')
    await cover.click()
    const sheet = page.getByRole('dialog', { name: 'Série' })
    const season = (n: number) => ({
      name: `Escolher temporada. Temporada ${n}`,
    })
    await expect(sheet.getByRole('button', season(4))).toBeVisible()
    // The Catálogo has no Episódio of it yet.
    await expect(
      sheet.getByText('Ainda não temos os episódios da Temporada 4.'),
    ).toBeVisible()
    await sheet.getByRole('button', season(4)).scrollIntoViewIfNeeded()
    await snap(page, info, 'temporada-folha')
    await sheet.getByRole('link', { name: 'Abrir página' }).click()
    await expect(page).toHaveURL(/\/serie\/tt9050701\?temporada=4$/)
    await expect(page.getByRole('button', season(4))).toBeVisible()

    // One it has shows its Episódios, also to a visitor.
    await page.context().clearCookies()
    await page.goto('/serie/tt9050701?temporada=2')
    await expect(page.getByRole('button', season(2))).toBeVisible()
    await expect(
      page.getByRole('list', { name: 'Temporada 2' }).getByRole('listitem'),
    ).toHaveCount(2)
    await snap(page, info, 'temporada-pagina')
  },
)

test(
  'the release sheet closes back to its cover',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/lancamentos')
    const cover = page.getByRole('link', { name: /Pequenos Milagres/ })
    await reactHydrated(cover)
    await snap(page, info, 'grade')
    await cover.click()
    const sheet = page.getByRole('dialog', { name: 'Filme' })
    await expect(sheet).toBeVisible()
    await expect(page).toHaveURL(/\/explorar\?destaque=lancamentos$/)
    if (info.project.name === 'mobile') {
      await expect
        .poll(() =>
          sheet.evaluate((el) => Math.round(el.getBoundingClientRect().bottom)),
        )
        .toBe(page.viewportSize()!.height)
      expect(
        await sheet.evaluate((el) => el.getBoundingClientRect().top),
      ).toBeGreaterThan(0)
    }
    await expect(
      sheet.getByRole('button', { name: 'Minha lista' }),
    ).toBeVisible()
    await snap(page, info, 'folha')
    await page.keyboard.press('Escape')
    await expect(cover).toBeFocused()
  },
)

test('Já vi in the film sheet stamps the release', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Lia', 'lia@example.org')
  await loginAs(page, 'lia@example.org')
  await page.goto('/lancamentos')
  const cover = page.getByRole('link', { name: /Pequenos Milagres/ })
  await reactHydrated(cover)
  await cover.click()
  const sheet = page.getByRole('dialog', { name: 'Filme' })
  const seen = sheet.getByRole('button', { name: 'Já vi', exact: true })
  await seen.click()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await expect(cover).toHaveAccessibleName(/Já vi/)
})

test('Minha lista and a Nota in the sheet update the release cover', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Nina', 'nina@example.org')
  await loginAs(page, 'nina@example.org')
  await page.goto('/lancamentos')
  const cover = page.getByRole('link', { name: /^Deserto Branco/ })
  const card = page.getByRole('listitem').filter({ has: cover })
  await reactHydrated(cover)
  await cover.click()
  const sheet = page.getByRole('dialog', { name: 'Filme' })
  await sheet.getByRole('button', { name: 'Minha lista' }).click()
  await expect(sheet.getByRole('status')).toHaveText('Na sua lista para ver.')
  await page.keyboard.press('Escape')
  // The cover's ⋯ menu says it too (#2718).
  await card.getByRole('button', { name: /^Opções: / }).click()
  const menu = page.getByRole('dialog', { name: 'Deserto Branco' })
  await expect(
    menu.getByRole('button', { name: 'Minha lista' }),
  ).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await cover.click()
  await sheet
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()
  await expect(cover).toHaveAccessibleName(/Já vi · 3,5 de 5 estrelas/)
  await page.reload()
  await expect(cover).toHaveAccessibleName(/Já vi · 3,5 de 5 estrelas/)
})

test(
  'an added film opens from its cover with only the sections it has',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/lancamentos')
    const cover = page.getByRole('link', {
      name: /^Guardiões: Hora Final/,
    })
    await reactHydrated(cover)
    await cover.click()
    const sheet = page.getByRole('dialog', { name: 'Filme' })
    await expect(sheet.getByText('Dana Whitfield')).toBeVisible()
    await snap(page, info, 'added-sheet', sheet)
    await expect(sheet.locator('#por-que')).toHaveCount(0)
    await sheet.getByRole('link', { name: 'Abrir página' }).click()
    await expect(page).toHaveURL(/\/filme\/tt9200601$/)
    await expect(
      page.getByRole('heading', { name: 'Guardiões: Hora Final', level: 1 }),
    ).toBeVisible()
    await expect(
      page.getByText(/Os últimos guardiões de uma cidade/),
    ).toBeVisible()
    await expect(page.getByText('Dana Whitfield')).toBeVisible()
    await expect(page.getByText(/2h11.*Ficção científica/)).toBeVisible()
    await expect(page.locator('#por-que, a[href="#por-que"]')).toHaveCount(0)
    await expect(
      page.getByText(/0 votos|Ainda não sabemos o suficiente do seu gosto/),
    ).toHaveCount(0)
    await snap(page, info, 'added-page')
  },
)

test('a visitor reads an added film without signing in', async ({ page }) => {
  await page.goto('/lancamentos')
  await page.goto('/filme/tt9200602')
  await expect(
    page.getByText('Uma astronauta perdida tenta voltar para casa.'),
  ).toBeVisible()
  await expect(page.getByText('Iris Okafor')).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Entrar', exact: true }).first(),
  ).toBeVisible()
})

test(
  'the public week and anime season keep their dates and kinds',
  { tag: '@layout' },
  async ({ page }, info) => {
    await page.goto('/lancamentos')
    const week = page.getByRole('link', { name: 'Semana', exact: true })
    await reactHydrated(week)
    await expect(page.locator('#intro')).toBeHidden()
    await snap(page, info, 'lista')
    await week.press('Enter')
    const show = page.getByRole('link', {
      name: /Luzes do Porto.*Episódio 2.*Horário a confirmar/,
    })
    await expect(show).toHaveAttribute('href', '/serie/tt9408201?temporada=1')
    await expect(page.getByText('Acompanho')).toHaveCount(0)
    await expect(
      page
        .getByRole('navigation', { name: 'Visualização de lançamentos' })
        .locator('[aria-current=page]'),
    ).toHaveText('Semana')
    await snap(page, info, 'semana')
    const calendar = page.getByRole('region', {
      name: 'Calendário de episódios',
    })
    await calendar.getByRole('link', { name: 'Anime', exact: true }).click()
    await expect(page.getByText('Nenhum episódio nesta semana.')).toBeVisible()
    await page.getByRole('link', { name: 'Próxima semana' }).click()
    await expect(page).toHaveURL(/vista=semana&data=2026-11-23&tipo=anime/)
    await page.reload()
    await expect(
      calendar.getByRole('link', { name: 'Anime', exact: true }),
    ).toHaveAttribute('aria-current', 'page')
    await page.getByRole('link', { name: 'Temporada', exact: true }).click()
    await expect(page.getByText('Nenhum anime nesta temporada.')).toBeVisible()
    await page.getByRole('link', { name: 'Próxima temporada' }).click()
    await expect(page).toHaveURL(/vista=temporada&data=2027-01-01&tipo=anime/)
    await expect(
      page.getByRole('heading', { name: 'Inverno de 2027' }),
    ).toBeVisible()
    expect(
      await page
        .locator('body')
        .evaluate((el) => el.scrollWidth <= window.innerWidth),
    ).toBe(true)
    await snap(page, info, 'temporada')
  },
)

test('the personal week lets the viewer opt into all shows', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/lancamentos?vista=semana&data=2026-11-16')
  const scope = page.getByRole('navigation', { name: 'Acompanhamento' })
  await expect(scope.getByRole('link', { name: 'Acompanho' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await snap(page, info, 'acompanhando')
  await scope.getByRole('link', { name: 'Todas' }).press('Enter')
  await expect(page).toHaveURL(/todas=sim/)
  await expect(scope.locator('[aria-current=page]')).toHaveText('Todas')
  await page
    .getByRole('link', { name: /Luzes do Porto.*Episódio 2/ })
    .press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Série' })
  await expect(sheet.getByRole('button', { name: 'Minha lista' })).toBeVisible()
  await expect(
    sheet.getByRole('link', { name: 'Abrir página' }),
  ).toHaveAttribute('href', '/serie/tt9408201?temporada=1')
  await snap(page, info, 'serie')
})

test('removing a list-only show in the sheet updates Acompanho in place', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one writer')
  await addOwner('Mila', 'mila@example.org')
  await loginAs(page, 'mila@example.org')
  await page.goto('/lancamentos?vista=semana&data=2026-11-16&todas=sim')
  const show = page.getByRole('link', { name: /Luzes do Porto.*Episódio 2/ })
  const sheet = page.getByRole('dialog', { name: 'Série' })
  const list = sheet.getByRole('button', { name: 'Minha lista' })
  await show.click()
  await list.click()
  await expect(list).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Escape')
  await page.getByRole('link', { name: 'Acompanho', exact: true }).click()
  await expect(page).not.toHaveURL(/todas=sim/)
  const start = await page.evaluate(() => performance.timeOrigin)
  await show.click()
  await list.click()
  await expect(list).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Escape')
  await expect(page.getByText('Nenhum episódio nesta semana.')).toBeVisible()
  await expect(show).toHaveCount(0)
  expect(await page.evaluate(() => performance.timeOrigin)).toBe(start)
})
