// A Série de TV's page (#529) over the build, on the fixture copy: a Dono of
// this test alone, halfway through Estação Norte, finds it among the Séries
// of the Galeria, opens it in the sheet (#990) and then its page: the
// seasons, her next episode, and "Marcar até aqui", which comes back to
// the page. A show's id under `/filme` goes to `/serie`.
// `E2E_SCREENSHOTS=<folder>` saves a capture.

import { markEpisodes } from '@filmes/engine'
import type { Locator, Page } from '@playwright/test'
import {
  addOwner,
  engineRun,
  expect,
  loginAs,
  notice,
  reactHydrated,
  snap,
  tab,
  test,
} from './support'

test('episode details expand and collapse without starting playback', async ({
  page,
}, info) => {
  const email = 'episode-details@example.org'
  await addOwner('Episode Details', email)
  await loginAs(page, email)
  await page.route('https://image.tmdb.org/**', (route) =>
    route.fulfill({ path: 'src/ui/fixture-posters/tt9000101-backdrop.svg' }),
  )
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ body: '' }),
  )
  await page.goto('/serie/tt9050701?temporada=2')
  const card = page.locator('#tt9050713')
  await expect(card).toContainText('A vila enfrenta uma tempestade.')
  await card.scrollIntoViewIfNeeded()
  await snap(page, info, 'episode-compact', card)
  const details = card.getByRole('button', { name: 'Detalhes de T2E1' })
  await expect(details).toHaveAttribute('aria-expanded', 'false')
  await details.press('Enter')
  await expect(card).toContainText('Direção · Ana')
  await expect(details).toBeFocused()
  await snap(page, info, 'episode-expanded', card)
  await details.press('Space')
  await expect(card).not.toContainText('Direção · Ana')
  await expect(details).toBeFocused()
  await expect(card.locator('video')).toHaveCount(0)
})

const ESTACAO = 'tt9050703'
/** A Temporada of 1,180 Episódios, `tt93470001` on, and one of 100 (#3474). */
const MIL_MARES = 'tt9347401'

test('a Dono opens a show she is watching and marks up to an episode', async ({
  page,
}, info) => {
  const slug = `pagina-serie-${info.project.name}`
  const email = `${slug}@example.org`
  await addOwner(`Pagina Serie ${info.project.name}`, email)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({ person: slug, show: ESTACAO, upTo: 'tt9050732' }),
    ),
  )
  await loginAs(page, email)

  await page.goto('/explorar?tipo=serie')
  // #990: the poster opens the show in a sheet over the Galeria, with
  // its seasons; the sheet links the page.
  // Before hydration the poster is a plain link to the page, not the sheet.
  const poster = page.getByRole('link', { name: 'Estação Norte (2015)' })
  await reactHydrated(poster)
  await poster.click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('list', { name: 'Temporada 2' })).toBeVisible()
  await snap(page, info, 'serie-folha')
  await sheet.getByRole('link', { name: 'Abrir página' }).click()
  await expect(page).toHaveURL(new RegExp(`/serie/${ESTACAO}$`, 'u'))
  await expect(
    page.getByRole('heading', { level: 1, name: 'Estação Norte' }),
  ).toBeVisible()
  await expect(page.getByRole('list', { name: 'Temporada 2' })).toBeVisible()
  await expect(page.getByText('Você parou em T1E2.')).toBeVisible()
  await expect(page.getByText('A seguir: T2E1 · Linha Nova')).toBeVisible()
  await snap(page, info, 'serie')

  await page
    .getByRole('button', { name: 'Marcar até T2E1 de Estação Norte' })
    .click()
  await expect(notice(page)).toContainText('Estação Norte: 1 episódio marcado.')
  await expect(page).toHaveURL(new RegExp(`/serie/${ESTACAO}\\?`, 'u'))
  await expect(page.getByText('Você terminou a série em T2E1.')).toBeVisible()

  // The episode takes it back where it was marked (#2977).
  await page.getByRole('button', { name: 'Desfazer Vi até aqui, T2E1' }).click()
  await expect(notice(page)).toContainText('Estação Norte: desfeito.')
  await expect(
    page.getByRole('button', { name: 'Marcar até T2E1 de Estação Norte' }),
  ).toBeVisible()
})

test('a show has its cast photos and a wide image (#3178)', async ({
  page,
}, info) => {
  const email = `serie-elenco-${info.project.name}@example.org`
  await addOwner(`Serie Elenco ${info.project.name}`, email)
  await loginAs(page, email)
  // No test reaches TMDB: a drawing stands in for each picture.
  await page.route('https://image.tmdb.org/**', (route) =>
    route.fulfill({
      path: route.request().url().includes('/w185/')
        ? 'src/ui/fixture-posters/tt9000601.svg'
        : 'src/ui/fixture-posters/tt9000101-backdrop.svg',
    }),
  )
  await page.goto('/serie/tt9050701')

  await expect(page.getByTestId('film-backdrop')).toBeVisible()
  await snap(page, info, 'serie-imagem-larga')
  const tab = page.getByRole('tab', { name: 'Elenco' })
  await reactHydrated(tab)
  await tab.click()
  const member = (name: string) =>
    page.getByRole('listitem').filter({ hasText: name })
  await expect(member('Nina Teles').locator('img')).toHaveAttribute(
    'src',
    'https://image.tmdb.org/t/p/w185/nInAtElEs.jpg',
  )
  await expect(member('Nina Teles')).toContainText('Dra. Alice')
  await expect(member('Otávio Reis').locator('img')).toHaveCount(0)
  await expect(member('Otávio Reis')).toContainText('OR')
  await snap(page, info, 'serie-elenco')
})

test('a show’s id under /filme goes to its /serie page', async ({
  page,
}, info) => {
  const email = `serie-filme-${info.project.name}@example.org`
  await addOwner(`Serie Filme ${info.project.name}`, email)
  await loginAs(page, email)

  await page.route('**/winter.jpg', (route) => route.abort())
  await page.goto('/filme/tt9050701')

  await expect(page).toHaveURL(/\/serie\/tt9050701$/u)
  await expect(page.getByRole('list', { name: 'Temporada 1' })).toBeVisible()
  await expect(page.getByText('A seguir: T1E1 · Chegada')).toBeVisible()
  const choose = page.getByRole('button', { name: /Escolher temporada/ })
  await reactHydrated(choose)
  expect(
    await choose.evaluate((el) => el.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(48)
  await choose.click()
  await expect(
    page.getByRole('button', { name: 'Temporada 1', exact: true }),
  ).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(choose).toBeFocused()
  await choose.click()
  await page.getByRole('button', { name: 'Temporada 2', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Temporada 1' })).toHaveCount(0)
  await expect(page.getByText('A vila enfrenta uma tempestade.')).toBeVisible()
  // One action alone is no menu (#2977).
  const more = page.getByRole('button', {
    name: 'Mais sobre T2E1 de Vila Serena',
  })
  await expect(more).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Marcar até T2E1 de Vila Serena' }),
  ).toBeVisible()
  const season = page.getByRole('list', { name: 'Temporada 2' })
  await expect(season.getByRole('heading', { name: /^T2E1 · / })).toBeVisible()
  const widths = await season
    .getByRole('listitem')
    .evaluateAll((items) => items.map((item) => item.clientWidth))
  expect(widths).toEqual([widths[0], widths[0]])
  await expect(page.locator('video')).toHaveCount(0)
  await snap(
    page,
    info,
    'serie-previas',
    page.getByRole('region', { name: 'Temporadas' }),
  )
  const narrow = await page.addStyleTag({
    content:
      '[aria-label="Temporada 2"] p {font-size: 2rem;line-height:1.4;max-width: 5em}',
  })
  await more.click()
  const sheet = page.getByRole('dialog', { name: /^T2E1 · / })
  await expect(sheet.getByText('A vila enfrenta uma tempestade.')).toBeVisible()
  await sheet.getByRole('button', { name: 'Fechar' }).click()
  await expect(more).toBeFocused()
  await narrow.evaluate((style) => {
    style.textContent = ''
  })
  await expect(more).toHaveCount(0)
  await expect(page.getByText('Você está em dia')).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: /^(Assistir|Continuar|Reproduzir) T/ }),
  ).toHaveCount(0)
})

test('the next episode has the title its card has', async ({ page }, info) => {
  const slug = 'a-seguir-' + info.project.name
  const email = slug + '@example.org'
  await addOwner('A Seguir ' + info.project.name, email)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({ person: slug, show: 'tt9050701', upTo: 'tt9050712' }),
    ),
  )
  await loginAs(page, email)
  await page.route('**/winter.jpg', (route) => route.abort())
  await page.goto('/serie/tt9050701')
  // The Catálogo calls it "Inverno".
  const next = page.getByText('A seguir: T2E1 · O inverno chega')
  await expect(
    page.getByRole('heading', { name: 'T2E1 · O inverno chega' }),
  ).toBeVisible()
  await snap(page, info, 'serie-a-seguir')
  await expect(next).toBeVisible()

  // Another season has titles of its own, and leaves this one.
  const choose = page.getByRole('button', { name: /Escolher temporada/ })
  await reactHydrated(choose)
  await choose.click()
  await page.getByRole('button', { name: 'Temporada 1', exact: true }).click()
  await expect(page.getByRole('list', { name: 'Temporada 1' })).toBeVisible()
  await expect(next).toBeVisible()
})

test('confirming across seasons and undoing preserves earlier history', async ({
  page,
}, info) => {
  const slug = 'lote-' + info.project.name
  const email = slug + '@example.org'
  await addOwner('Lote ' + info.project.name, email)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({ person: slug, show: ESTACAO, upTo: 'tt9050731' }),
    ),
  )
  await loginAs(page, email)
  await page.goto('/serie/' + ESTACAO)
  const choose = page.getByRole('button', {
    name: 'Escolher temporada. Temporada 1',
  })
  await reactHydrated(choose)
  await choose.click()
  await page.getByRole('button', { name: 'Temporada 2', exact: true }).click()
  const mark = page.getByRole('button', {
    name: 'Marcar até T2E1 de Estação Norte',
  })
  await reactHydrated(mark)
  // The question is asked in the episode's sheet.
  await mark.click()
  await expect(
    page.getByText(
      'Marcar 2 episódios como vistos por Lote ' + info.project.name + '?',
    ),
  ).toBeVisible()
  await snap(page, info, 'serie-confirmar')
  await page.getByRole('button', { name: 'Cancelar', exact: true }).click()
  await mark.click()
  await page.getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(page.getByText('Você terminou a série em T2E1.')).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Desfazer Vi até aqui, T2E1' }),
  ).toBeVisible()
  await page.reload()
  await page
    .getByRole('button', { name: 'Desfazer o que marquei em Estação Norte' })
    .click()
  await expect(notice(page)).toContainText('Estação Norte: desfeito.')
  await page.reload()
  await expect(page.getByText('Você parou em T1E1.')).toBeVisible()
})

test('Já vi on a show goes on and off, and takes no day', async ({
  page,
}, info) => {
  const email = `serie-ja-vi-${info.project.name}@example.org`
  await addOwner(`Serie Já Vi ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto(`/serie/${ESTACAO}`)
  const seen = page.getByRole('button', { name: 'Já vi', exact: true })
  await reactHydrated(seen)
  await expect(seen).toHaveAttribute('aria-pressed', 'false')
  await seen.click()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
  await page.reload()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
  await reactHydrated(seen)
  await seen.click()
  await expect(seen).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('button', { name: 'Desfazer' }).click()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
})

/** A Dono of this test alone, who stopped Mil Marés at T1E149. */
async function loginInsideMilMares(page: Page, project: string) {
  const slug = 'mil-mares-' + project
  const email = slug + '@example.org'
  await addOwner('Mil Mares ' + project, email)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({ person: slug, show: MIL_MARES, upTo: 'tt93470149' }),
    ),
  )
  await loginAs(page, email)
}

/** Marks up to T1E150 and takes it back: `first` stays the first card. */
async function marksAndUndoes(page: Page, mark: Locator, first: Locator) {
  await mark.click()
  await expect(notice(page)).toContainText('Mil Marés: 1 episódio marcado.')
  await expect(first).toContainText('T1E150')
  await page
    .getByRole('button', { name: 'Desfazer Vi até aqui, T1E150' })
    .click()
  await expect(notice(page)).toContainText('Mil Marés: desfeito.')
  await expect(first).toContainText('T1E150')
}

test('a giant Temporada comes in parts, by ranges, and a mark leaves her in hers', async ({
  page,
}, info) => {
  await loginInsideMilMares(page, info.project.name)

  // What the server sends has a part of the range of her next one.
  const served = await (await page.request.get('/serie/' + MIL_MARES)).text()
  expect(served).toContain('id="tt93470150"')
  expect(served.match(/<li id="tt9347/g)!.length).toBeLessThan(50)

  await page.goto('/serie/' + MIL_MARES)
  const hers = page.getByRole('list', {
    name: 'Temporada 1, episódios 101 a 200',
  })
  const cards = hers.getByRole('listitem')
  await expect(cards.first()).toContainText('T1E150')
  const mark = page.getByRole('button', {
    name: 'Marcar até T1E150 de Mil Marés',
  })
  await reactHydrated(mark)
  await snap(page, info, 'serie-faixas')

  // More of them as she scrolls, to the end of the range.
  await expect(async () => {
    await cards.last().scrollIntoViewIfNeeded()
    await expect(cards).toHaveCount(51, { timeout: 500 })
  }).toPass()
  await expect(cards.last()).toContainText('T1E200')

  await marksAndUndoes(page, mark, cards.first())
  await page
    .getByRole('button', { name: 'Ver os 49 episódios anteriores' })
    .click()
  await expect(cards.first()).toContainText('T1E101')

  const choose = page.getByRole('button', { name: /^Escolher faixa/ })
  await choose.click()
  await snap(page, info, 'serie-faixas-abertas')
  await page
    .getByRole('button', { name: 'Episódios 1101 a 1180', exact: true })
    .click()
  await expect(choose).toBeFocused()
  await expect(
    page
      .getByRole('list', { name: 'Temporada 1, episódios 1101 a 1180' })
      .getByRole('listitem')
      .first(),
  ).toContainText('T1E1101')

  // One of 100 has every card and no ranges.
  await page.getByRole('button', { name: /^Escolher temporada/ }).click()
  await page.getByRole('button', { name: 'Temporada 2', exact: true }).click()
  await expect(choose).toHaveCount(0)
  await expect(
    page.getByRole('list', { name: 'Temporada 2' }).getByRole('listitem'),
  ).toHaveCount(100)
})

test('a link to a far Episódio opens at it, in its range', async ({
  page,
}, info) => {
  // A visitor's: the server never sees the section of an address.
  await page.goto('/serie/' + MIL_MARES + '#tt93470950')
  const card = page.locator('[id="tt93470950"]')
  await expect(card.getByRole('heading')).toBeInViewport()
  await expect(
    page.getByRole('button', {
      name: 'Escolher faixa de episódios. Episódios 901 a 1000',
    }),
  ).toBeVisible()
  await snap(page, info, 'serie-episodio-distante')
})

test(
  'a long Temporada goes on by itself, with its selector at hand, and Back finds the same place',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginInsideMilMares(page, `rola-${info.project.name}`)
    await page.goto('/serie/' + MIL_MARES + '#tt93470095')
    const episode = (number: number) =>
      page.locator(`[id="tt9347${String(number).padStart(4, '0')}"]`)
    const heading = (number: number) => episode(number).getByRole('heading')
    await expect(heading(95)).toBeInViewport()
    const range = page.getByRole('button', { name: /^Escolher faixa/ })
    await reactHydrated(range)
    await expect(range).toHaveText('1–100')

    // Past the 100th with nothing pressed.
    await episode(105).evaluate((card) => card.scrollIntoView())
    await expect(range).toHaveText('101–200')
    await expect(range).toBeInViewport({ ratio: 1 })
    // The card stops under the selectors, not behind them. The jump above went
    // over cards the browser had only guessed the height of, and as it draws
    // them it may hold the one before, half under the selectors, in place of
    // this one (#3711). So it is asked again, once that one is drawn.
    await expect
      .poll(() =>
        heading(104).evaluate((title) =>
          title.checkVisibility({ contentVisibilityAuto: true }),
        ),
      )
      .toBe(true)
    await episode(105).evaluate((card) => card.scrollIntoView())
    const [bar, card] = await Promise.all([
      range.boundingBox(),
      episode(105).boundingBox(),
    ])
    expect(card!.y).toBeGreaterThanOrEqual(bar!.y + bar!.height)
    await page.screenshot({ path: info.outputPath('rolando.png') })

    // From there she jumps, and lands on it.
    await range.click()
    const wanted = page.getByRole('button', {
      name: 'Episódios 301 a 400',
      exact: true,
    })
    await expect(
      page.getByRole('button', { name: 'Episódios 101 a 200', exact: true }),
    ).toBeFocused()
    if (info.project.name === 'mobile')
      await expect(
        page.getByRole('dialog', { name: 'Faixa de episódios' }),
      ).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(wanted).toBeHidden()
    await expect(range).toBeFocused()
    await range.click()
    await wanted.click()
    await expect(range).toHaveText('301–400')
    await expect(heading(301)).toBeInViewport()
    await expect(
      page.getByRole('button', { name: 'Ver os 100 episódios anteriores' }),
    ).toBeVisible()

    // Another page of the site, and back to the card she was at.
    await episode(320).evaluate((at) => at.scrollIntoView())
    await episode(330).evaluate((at) => at.scrollIntoView())
    await expect(heading(330)).toBeInViewport()
    await tab(page, 'Amigos').click()
    await expect(
      page.getByRole('heading', { level: 1, name: 'Amigos' }),
    ).toBeVisible()
    await page.goBack()
    await expect(heading(330)).toBeInViewport()
    await expect(range).toHaveText('301–400')
  },
)

test('after its last Episódio, a Temporada leads to the next', async ({
  page,
}) => {
  await page.goto('/serie/' + MIL_MARES + '#tt93471175')
  const next = page.getByRole('button', { name: 'Ir para a Temporada 2' })
  await reactHydrated(next)
  await next.click()
  const first = page.locator('[id="tt93480001"]')
  await expect(first).toBeFocused()
  await expect(first).toBeInViewport()
  // It is the last: nothing goes on from it.
  await expect(page.getByRole('button', { name: /^Ir para/ })).toHaveCount(0)
})

/** The Temporadas `page` asks the server for (#3486), by the names of what a
 * read sends. */
function seasonReads(page: Page) {
  const reads: string[] = []
  page.on('request', (request) => {
    const url = decodeURIComponent(request.url())
    if (url.includes('/_serverFn/') && url.includes('"season"')) reads.push(url)
  })
  return reads
}

test('the next Temporada is read as she reaches for the selector, and none twice', async ({
  page,
}, info) => {
  const email = `temporada-lida-${info.project.name}@example.org`
  await addOwner(`Temporada Lida ${info.project.name}`, email)
  await loginAs(page, email)
  await page.route('**/winter.jpg', (route) => route.abort())
  const reads = seasonReads(page)
  await page.goto('/serie/tt9050701')
  const choose = page.getByRole('button', { name: /^Escolher temporada/ })
  await reactHydrated(choose)
  await expect.poll(() => reads.length).toBe(1)

  // The keyboard is an intent as good as the mouse.
  await choose.focus()
  await expect.poll(() => reads.length).toBe(2)
  await choose.click()
  await page.getByRole('button', { name: 'Temporada 2', exact: true }).click()
  await expect(page.getByText('A vila enfrenta uma tempestade.')).toBeVisible()
  expect(reads).toHaveLength(2)

  // Another page of the site, and back.
  await tab(page, 'Amigos').click()
  await expect(page).toHaveURL(/\/amigos$/u)
  // The address changes first: until Amigos is there, Back finds the Série as
  // it was.
  await expect(
    page.getByRole('heading', { level: 1, name: 'Amigos' }),
  ).toBeVisible()
  await page.goBack()
  // The Temporada she had open, whichever of the two it finds.
  await expect(page.getByRole('list', { name: 'Temporada 2' })).toBeVisible()
  expect(reads).toHaveLength(2)
})

test('a visitor browses the Temporadas and no read of one leaves the page', async ({
  page,
}) => {
  const reads = seasonReads(page)
  await page.goto('/serie/tt9050701')
  const choose = page.getByRole('button', { name: /^Escolher temporada/ })
  await reactHydrated(choose)
  await choose.hover()
  await choose.click()
  await page.getByRole('button', { name: 'Temporada 2', exact: true }).click()
  // The Catálogo's title, or TMDB's once a page has read it (#3790).
  await expect(
    page.getByRole('heading', { name: /^T2E1 · (Inverno|O inverno chega)$/ }),
  ).toBeVisible()
  expect(reads).toHaveLength(0)
})

test('Pausado and Larguei from the ⋯: out of Continuar assistindo, in Para ver and on her Perfil, until undone', async ({
  page,
}, info) => {
  const slug = `estado-serie-${info.project.name}`
  const email = `${slug}@example.org`
  await addOwner(`Estado Serie ${info.project.name}`, email)
  await engineRun((engine) =>
    engine.run(
      markEpisodes({ person: slug, show: ESTACAO, upTo: 'tt9050731' }),
    ),
  )
  await loginAs(page, email)
  await page.goto(`/serie/${ESTACAO}`)
  const more = page.getByRole('button', { name: 'Mais opções' })
  await reactHydrated(more)
  await more.click()
  const paused = page.getByRole('button', { name: 'Pausado' })
  await expect(paused).toHaveAttribute('aria-pressed', 'false')
  await snap(page, info, 'serie-estado')
  await paused.click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Pausada:' }),
  ).toBeVisible()
  await expect(page.getByText(/^Você pausou esta série/)).toBeVisible()
  await snap(page, info, 'serie-pausada')

  await page.goto('/para-ver')
  const show = page.getByRole('link', { name: /^Estação Norte/ })
  await expect(show).toHaveCount(0)
  await page.getByRole('link', { name: 'Pausadas', exact: true }).click()
  await expect(show).toBeVisible()
  await snap(page, info, 'para-ver-pausadas')
  await page.goto(`/u/${slug}`)
  await expect(
    page.getByRole('region', { name: 'Séries pausadas' }).getByRole('link'),
  ).toHaveCount(1)
  await snap(page, info, 'perfil-pausadas')

  await page.goto(`/serie/${ESTACAO}`)
  await reactHydrated(more)
  await more.click()
  await expect(paused).toHaveAttribute('aria-pressed', 'true')
  await paused.click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Desfeito:' }),
  ).toBeVisible()
  await expect(page.getByText(/^Você pausou esta série/)).toHaveCount(0)
})
