// Explorar, the Galeria (#556, #1478), over the build and the fixture's
// films, as Bruno: a genre from the chip menus and "Não vi" narrow it and go
// into the address, the grid grows as
// it scrolls and draws only the rows near the screen (#894), and a poster
// opens the film's page. The rating mode (#569) and the poster's
// Já vi (#562), "Quero ver" (#566) and Indicação (#567) write for Pessoas
// of their own test.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { personView, recommend, recommendSession } from '@filmes/engine'
import { type Locator, type Page, type TestInfo } from '@playwright/test'
import {
  addOwner,
  addPerson,
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  notice,
  ownName,
  reactHydrated,
  section,
  sizeText,
  snap,
  tab,
  test,
  pastSignUpStep,
} from './support'

// The home can add two releases to the 123 films (#2459) and two show
// premieres to the 6 Séries de TV (#4082). Read them before anyone opens
// Explorar, whose visitor page is cached for 10 min.
const filmCount = 125
const showCount = 8
/** Every kind, the default (#2713): the films and the Séries de TV. */
const catalogSize = filmCount + showCount

test.beforeEach(async ({ request }) => {
  await expect(await request.get('/explorar?destaque=lancamentos')).toBeOK()
})

const resultCount = (page: Page) =>
  page.locator('p[aria-live=polite]').filter({ hasText: /^[\d.]+ títulos?$/ })

/** The grid: Títulos while it mixes films and séries, Filmes under Filmes
 * and where she rates for another Pessoa. */
const posters = (page: Page) =>
  page
    .getByRole('list', { name: /^(Títulos|Filmes|Anime)$/ })
    .getByRole('listitem')

/** A poster's ⋯ sheet (#2968): Já vi, her stars, Minha lista and the
 * Indicação live there, as on Início. Before the page hydrates, the button does nothing. */
async function cardMenu(page: Page, poster: Locator) {
  const menu = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('link', { name: 'Ver detalhes' }) })
  await expect(async () => {
    await poster.getByRole('button', { name: /^Opções: / }).click()
    await expect(menu).toBeVisible({ timeout: 1000 })
  }).toPass()
  return menu
}

/** The filter sheet (#989): "Filtros", the search row's button (#2715). */
const sheet = (page: Page, name = 'Filtros') =>
  page.getByRole('dialog', { name })

/** The band's button opens the sheet; a tap before the page hydrates
 * opens nothing, so it taps again until the sheet is there. */
async function openSheet(page: Page, name = 'Filtros') {
  await expect(async () => {
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click()
    await expect(sheet(page, name)).toBeVisible({ timeout: 1000 })
  }).toPass()
}

/** Opens a row of Mais filtros, or a line's Ver todos (#3176): the same
 * dialog, with the page's name. */
async function openPage(page: Page, title: string) {
  await sheet(page)
    .getByRole('button', { name: `Ver todos, ${title}`, exact: true })
    .or(
      sheet(page)
        .getByRole('listitem')
        .getByRole('button', { name: new RegExp(`^${title}`) }),
    )
    .click()
  const opened = sheet(page, title)
  await expect(opened).toBeVisible()
  return opened
}

/** Under 900px the filters cover the screen (#2717). */
const onPhone = (page: Page) => (page.viewportSize()?.width ?? 0) < 900

/** A chip of Explorar's bar opens its menu, whose choice is a link (#1478).
 * On the phone Gênero opens its facet's screen, where a value goes in the
 * draft and Ver N títulos applies it. */
async function pick(page: Page, menu: string, choice: string) {
  if (menu === 'Gênero' && onPhone(page)) {
    const chip = page
      .locator('[data-chip-row]')
      .getByRole('button', { name: /^Gênero/ })
    const facet = sheet(page, 'Gênero')
    await reactHydrated(chip)
    await expect(async () => {
      await chip.click()
      await expect(facet).toBeVisible({ timeout: 1000 })
    }).toPass()
    await facet.getByRole('button', { name: new RegExp(`^${choice}`) }).click()
    await facet.getByRole('button', { name: /^Ver \d+/ }).click()
    await expect(facet).toBeHidden()
    return
  }
  const summary = page
    .locator('button[aria-haspopup="menu"]')
    .filter({ visible: true, hasText: new RegExp(`^${menu}`) })
  const link = page
    .getByRole('menu', { name: menu })
    .getByRole('menuitem', { name: choice, exact: true })
  await reactHydrated(summary)
  await expect(async () => {
    if (!(await link.isVisible())) await summary.click()
    await expect(link).toBeVisible({ timeout: 1000 })
  }).toPass()
  await link.click()
  // The menu closes on the choice; the next pick waits for it to be gone,
  // or it would press an item of the panel on its way out.
  await expect(page.getByRole('menu', { name: menu })).toBeHidden()
}

/** Bruno gave a Nota to O Farol de Areia, a Drama: "Não vi" leaves it out. */
const farolIsOut = (page: Page) =>
  expect(
    page.getByRole('link', { name: 'O Farol de Areia (2012)' }),
  ).toHaveCount(0)

/** Jumps to the page's foot until every page of the grid came: each jump
 * puts its end on the screen, which fetches the next page (#931). A screen
 * at a time took a phone's posters past the test's time on a busy
 * machine (#984). */
async function scrollToTheEnd(page: Page) {
  const more = page.getByRole('button', {
    name: /Mais filmes|Mais títulos|Carregando/,
  })
  await expect(async () => {
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    )
    await expect(more).toHaveCount(0, { timeout: 1000 })
  }).toPass({ timeout: 20_000 })
}

/** Scrolls down about a screen at a time until `done` holds. */
async function scrollUntil(page: Page, done: () => Promise<void>) {
  await expect(async () => {
    await page.mouse.wheel(0, 1000)
    await done()
  }).toPass({ timeout: 30_000 })
}

test(
  'the Galeria narrows by genre and “Não vi”, pages, and opens a film',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await tab(page, 'Explorar').click()

    await expect(page).toHaveURL(/\/explorar$/)
    await expect(resultCount(page)).toHaveText(`${catalogSize} títulos`)
    await expect(
      page.getByRole('link', { name: 'Pequenos Milagres (2019)' }),
    ).toBeVisible()
    await snap(page, info, 'galeria')
    // On the phone, the first poster sits in the first half of the screen
    // (#1599).
    if (info.project.name === 'mobile') {
      const first = await posters(page).first().boundingBox()
      const screen = page.viewportSize()
      expect(first!.y).toBeLessThan(screen!.height / 2)
    }

    // The chip menus (#1478): each choice applies at once.
    await pick(page, 'Gênero', 'Drama')
    await expect(page).toHaveURL(/[?&]genero=Drama$/)
    // Já vi goes around in place, with no menu (#3173).
    const row = page.locator('[data-chip-row]')
    const seen = row.getByRole('link', { name: 'Já vi', exact: true })
    const unseen = row.getByRole('link', { name: /^Não vi\s*, incluído$/ })
    await reactHydrated(seen)
    await seen.click()
    await expect(page).toHaveURL(/[?&]genero=Drama&visto=sim$/)
    await row.getByRole('link', { name: /^Já vi\s*, incluído$/ }).click()
    await expect(page).toHaveURL(/[?&]genero=Drama&visto=nao$/)
    await snap(page, info, 'galeria-filtros')
    await expect(
      page.getByRole('button', { name: 'Tirar Drama' }),
    ).toBeVisible()

    await expect(resultCount(page)).not.toHaveText(`${catalogSize} títulos`)
    await farolIsOut(page)

    await page.goto('/explorar')
    await expect(page).toHaveURL(/genero=Drama&visto=nao$/)
    await unseen.click()
    await expect(page).toHaveURL(/genero=Drama$/)
    await expect(seen).toBeVisible()
    await page.getByRole('button', { name: 'Tirar Drama' }).click()
    await expect(page).toHaveURL(/\/explorar$/)
    await expect(resultCount(page)).toHaveText(`${catalogSize} títulos`)
    await expect(posters(page).first()).toBeVisible()
    // Nothing loads past the screen until its end comes on it, so "Mais
    // títulos" follows the last poster drawn, with no blank gap (#931).
    const button = page.getByRole('button', { name: 'Mais títulos' })
    await expect(button).toBeAttached()
    await expect(async () => {
      const last = await posters(page).last().boundingBox()
      const foot = await button.boundingBox()
      expect(foot!.y - (last!.y + last!.height)).toBeLessThan(100)
    }).toPass()
    // Scrolling brings the pages one after the other, up to the last, with
    // nothing in the address; the grid draws only the rows near the screen.
    await scrollToTheEnd(page)
    await expect(page).toHaveURL(/\/explorar$/)
    await expect(
      page.getByRole('link', { name: 'Pequenos Milagres (2019)' }),
    ).toHaveCount(0)
    expect(await posters(page).count()).toBeLessThan(catalogSize)
    await snap(page, info, 'galeria-fim')

    // #990: a poster opens the film's page in a sheet over the grid, which
    // links the page itself. The last one has no votes: a show premiere.
    await posters(page).last().getByRole('link').first().click()
    const film = page.getByRole('dialog')
    await expect(
      film.getByRole('heading', { name: 'Série', exact: true }),
    ).toBeVisible()
    await expect(page).toHaveURL(/\/explorar$/)
    await film.getByRole('link', { name: 'Abrir página' }).click()
    await expect(page).toHaveURL(/\/(filme|serie)\/tt\d+$/)
  },
)

// Explorar open to a visitor (#2061, map #2059): the Catálogo by votes with
// its filters, in the outside shell, no taste control and nothing of Bruno;
// an action that writes leads to Entrar, which comes back to the same
// query. Her page may be kept 10 minutes and is indexable; Bruno's stays
// private.
test('a visitor explores the Catálogo, and Entrar brings her back', async ({
  page,
}, info) => {
  const response = await page.goto('/explorar')
  expect(response?.status()).toBe(200)
  expect(response?.headers()['cache-control']).toBe('public, max-age=600')
  expect(response?.headers()['x-robots-tag']).toBeUndefined()
  const html = await response!.text()
  expect(html).not.toMatch(/noindex/)
  expect(html).not.toMatch(/bruno/i)
  const robots = await page.request.get('/robots.txt')
  // Only Exa's crawler is kept out: no other group closes the site.
  const closed = (await robots.text())
    .split(/\n\s*\n/)
    .filter((group) => /^Disallow: *\/(explorar)?\s*$/m.test(group))
  expect(closed.map((group) => group.match(/^User-agent: .+$/gm))).toEqual([
    ['User-agent: ExaSearchBot', 'User-agent: ExaBot'],
  ])

  await expect(resultCount(page)).toHaveText(`${catalogSize} títulos`)
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(
    0,
  )
  await expect(page.getByRole('link', { name: 'Dar notas' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Já vi' })).toHaveCount(0)
  await expect(page.locator('[aria-label*="Nota prevista"]')).toHaveCount(0)
  await snap(page, info, 'galeria-visitante')

  // The searches of Filtros read the Catálogo alone, so they answer her too.
  await openSheet(page)
  await expect(sheet(page).getByRole('region', { name: 'Já vi' })).toHaveCount(
    0,
  )
  for (const [title, field, text, found] of [
    [
      'Pessoas, saga e estúdio',
      'Buscar pessoa, saga ou estúdio',
      'Helena',
      'Helena Prado',
    ],
    ['Tags', 'Buscar tag', 'omanc', 'Romance'],
  ] as const) {
    const facet = await openPage(page, title)
    // Every tag is there to browse, in its group (#3371).
    if (title === 'Tags')
      for (const name of ['Mais usadas', 'O que acontece', 'Outras tags'])
        await expect(
          facet.getByRole('group', { name }).getByRole('button').first(),
        ).toBeVisible()
    // The server function answers her (a tag the page already lists shows no
    // new chip, so the answer itself is what is checked).
    const answers: string[] = []
    page.on('response', async (response) => {
      if (response.url().includes('/_serverFn/') && response.ok())
        answers.push(await response.text().catch(() => ''))
    })
    await facet.getByRole('searchbox', { name: field }).fill(text)
    await expect.poll(() => answers.join()).toContain(found)
    if (found === 'Helena Prado')
      await expect(
        facet
          .getByRole('group', { name: 'Diretor ou ator' })
          .getByRole('button', { name: /Helena Prado/ }),
      ).toBeVisible()
    await facet.getByRole('button', { name: 'Voltar' }).click()
  }

  // What reads a Pessoa leaves her address, and Dar notas goes to Entrar.
  await page.goto('/explorar?visto=sim&ordem=prevista')
  await expect(page).toHaveURL(/\/explorar$/)
  await page.goto('/explorar?avaliar=1')
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Fexplorar%3Favaliar%3D1$/)
  await page.goto('/explorar')

  // A poster's sheet has the page's marks, which lead to Entrar and the film.
  const poster = page
    .getByRole('link', { name: 'Pequenos Milagres (2019)' })
    .first()
  await reactHydrated(poster)
  await poster.click()
  const film = page.getByRole('dialog', { name: 'Filme' })
  await expect(
    film.getByRole('link', { name: 'Minha lista', exact: true }),
  ).toHaveAttribute('href', '/entrar?voltar=%2Ffilme%2Ftt9000601')
  await film.getByRole('button', { name: 'Fechar' }).click()

  await pick(page, 'Gênero', 'Drama')
  await expect(page).toHaveURL(/\/explorar\?genero=Drama$/)
  await expect(resultCount(page)).not.toHaveText(`${catalogSize} títulos`)
  const seen = (await cardMenu(page, posters(page).first())).getByRole('link', {
    name: /^Entre para dizer que já viu /,
  })
  await expect(seen).toHaveAttribute(
    'href',
    '/entrar?voltar=%2Fexplorar%3Fgenero%3DDrama',
  )
  await seen.click()
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Fexplorar%3Fgenero%3DDrama$/)
  await page.getByRole('link', { name: 'Entrar com Google' }).click()
  await page.getByLabel('E-mail').fill('bruno@example.org')
  await page.getByRole('button', { name: 'Continuar' }).click()
  await pastSignUpStep(page)
  await expect(page).toHaveURL(/\/explorar\?genero=Drama$/)
  await expect(tab(page, 'Explorar')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Dar notas' })).toBeVisible()

  const owner = await page.goto('/explorar')
  expect(owner?.headers()['cache-control']).toBe('private, no-store')
})

test('a shelf opens the filtered Galeria with the filter in the address', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/explorar?ordem=nota')
  const shelves = page.getByRole('navigation', { name: 'Destaques' })

  await shelves.getByRole('link', { name: 'Top 250' }).click()
  await expect(page).toHaveURL(/\/explorar\?maior_nota=sim&ordem=nota$/)
  await expect(resultCount(page)).toHaveText('2 títulos')
  await expect(posters(page).first().getByRole('link')).toHaveAccessibleName(
    /^As Horas Lentas \(2021\), 1h44, IMDb 7,4/,
  )
  await expect(shelves.getByRole('link', { name: 'Top 250' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await snap(page, info, 'galeria-prateleira')
  // Three taps on each (#3173): in, out, off.
  const criterion = shelves.getByRole('link', { name: 'Criterion' })
  await criterion.click()
  await expect(page).toHaveURL(/curadoria=Q1204187&maior_nota=sim&ordem=nota$/)
  await criterion.click()
  await expect(page).toHaveURL(
    /sem-curadoria=Q1204187&maior_nota=sim&ordem=nota$/,
  )
  await expect(criterion).toHaveAccessibleName(/^Criterion\s*, excluído$/)
  await criterion.click()

  await shelves.getByRole('link', { name: 'Palma de Ouro' }).click()
  await expect(page).toHaveURL(/premio=Q179808&maior_nota=sim&ordem=nota$/)
  await shelves.getByRole('link', { name: 'Top 250' }).click()
  await expect(page).toHaveURL(/premio=Q179808&sem-maior_nota=sim&ordem=nota$/)
  await expect(
    page.getByRole('button', { name: 'Tirar sem Top 250' }),
  ).toBeVisible()
  await shelves.getByRole('link', { name: 'Top 250' }).click()
  await expect(page).toHaveURL(/premio=Q179808&ordem=nota$/)
  await expect(page.getByText('Nenhum título com esses filtros')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Tirar Palma de Ouro' }),
  ).toBeVisible()
})

// #3173: the second tap on a value of Nota mínima means below it, and on the
// Top 250, without it. The count of Filtros agrees with the grid.
test(
  'a second tap on a Nota shows the titles below it, and the count says so',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?ordem=nota&votos=1')
    const seven = page.getByRole('menuitem', { name: /^7 ou mais/ })
    const card = (name: string) =>
      page.getByRole('link', { name: new RegExp(`^${name}`) })
    await pick(page, 'Nota mínima', '7 ou mais')
    await expect(page).toHaveURL(/nota=7&votos=1&ordem=nota$/)
    await expect(card('As Horas Lentas')).toBeVisible()

    await page.getByRole('button', { name: 'Nota 7+', exact: true }).click()
    await seven.click()
    await expect(page).toHaveURL(/sem-nota=7&votos=1&ordem=nota$/)
    await expect(
      page.getByRole('button', { name: 'Nota abaixo de 7', exact: true }),
    ).toBeVisible()
    await expect(card('As Horas Lentas')).toHaveCount(0)
    const shown = (await resultCount(page).textContent())!.trim()
    expect(shown).toMatch(/^[1-9]\d* títulos?$/)
    await openSheet(page)
    await expect(
      sheet(page).getByRole('button', { name: `Ver ${shown}` }),
    ).toBeVisible()
    const below = sheet(page)
      .getByRole('region', { name: 'Nota do IMDb' })
      .getByRole('button', { name: /^7\+/ })
    await expect(below).toHaveAccessibleName(/^7\+\s*, excluído$/)
    await snap(page, info, 'nota-abaixo')
    await below.click()
    await expect(below).toHaveAccessibleName('7+')
  },
)

/** The chip that turns Dar notas on and off (#3174). */
const rateChip = (page: Page) =>
  page.getByRole('link', { name: 'Dar notas', exact: true })

/** What stays while Dar notas goes on and off: where the page is, the first
 * poster on the screen, the filters and the text of the search. */
const placeOf = (page: Page) =>
  page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-card-title]')]
    const first = cards.find((card) => card.getBoundingClientRect().top > 180)
    return {
      scroll: Math.round(window.scrollY),
      titles: cards.map((card) => card.getAttribute('data-card-title')),
      first: first?.getAttribute('data-card-title'),
      top: Math.round(first?.getBoundingClientRect().top ?? 0),
      chips: document.querySelector('[data-chip-row]')?.textContent,
      search: document.querySelector<HTMLInputElement>('[type=search]')?.value,
    }
  })

// Dar notas is a state of the grid (#3174): the chip lights up in place, the
// same titles stay where they were, and nothing is read again.
test(
  'Dar notas goes on and off over the same grid, with no read of the list',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    for (const list of ['tipo=filme&visto=nao&ordem=ano', 'q=ca&visto=nao']) {
      await page.goto(`/explorar?${list}`)
      const rate = rateChip(page)
      await reactHydrated(rate)
      await expect(rate).not.toHaveAttribute('aria-current')
      if (!list.startsWith('q=')) {
        await page.evaluate(() => window.scrollTo(0, 500))
        await expect
          .poll(() => page.evaluate(() => window.scrollY))
          .toBeGreaterThan(200)
      }
      await page.waitForLoadState('networkidle')
      // The same poster elements, not others like them.
      await page
        .locator('[data-card-title]')
        .evaluateAll((all) => all.forEach((card) => (card.id ||= 'kept')))
      const before = await placeOf(page)
      expect(before.titles.length).toBeGreaterThan(0)
      const reads: string[] = []
      page.on('request', (request) => {
        if (request.url().includes('/_serverFn/')) reads.push(request.url())
      })

      await rate.click()
      await expect(page).toHaveURL(`/explorar?avaliar=1&${list}`)
      await expect(rate).toHaveAttribute('aria-current', 'true')
      expect(await placeOf(page)).toEqual(before)

      await rate.click()
      await expect(page).toHaveURL(`/explorar?${list}`)
      await expect(rate).not.toHaveAttribute('aria-current')
      expect(await placeOf(page)).toEqual(before)
      await expect(page.locator('[data-card-title]:not(#kept)')).toHaveCount(0)

      // Voltar and a reload read it from the address.
      await page.goBack()
      await expect(rate).toHaveAttribute('aria-current', 'true')
      expect(reads).toEqual([])
      page.removeAllListeners('request')
      await page.reload()
      await expect(rate).toHaveAttribute('aria-current', 'true')
      await expect(page.getByText('Voltar ao Explorar')).toHaveCount(0)
      await expect(page.getByText('Trazer de outro site')).toHaveCount(0)
      await snap(page, info, `dar-notas-${list.slice(0, 1)}`)
    }
  },
)

// What waits for Pronto stays in the draft with its bar when Dar notas goes
// off, and in another list (#3174).
test(
  'the Notas not saved yet survive Dar notas going off, in every list',
  { tag: '@layout' },
  async ({ page }, info) => {
    const name = ownName('Rascunho')
    const email = `${name.toLowerCase().replace(' ', '.')}@example.org`
    await addOwner(name, email)
    await loginAs(page, email)
    await page.goto('/explorar?destaque=lancamentos')
    const rate = rateChip(page)
    const strip = page.getByRole('dialog', { name: /^Nota de / })
    const film = page.getByRole('link', { name: /^Pequenos Milagres/ })
    await reactHydrated(rate)
    await rate.click()
    await expect(page).toHaveURL('/explorar?avaliar=1&destaque=lancamentos')
    await expect(rate).toHaveAttribute('aria-current', 'true')
    await film.click()
    await expect(strip).toBeVisible()
    await snap(page, info, 'dar-notas-lancamentos')
    await strip
      .getByRole('button', { name: '4 de 5 estrelas', exact: true })
      .click()
    await expect(film).toHaveAccessibleName(/Já vi · 4 de 5 estrelas/)
    await expect(page.getByText('1 nota a gravar')).toBeVisible()

    await rate.click()
    await expect(page).toHaveURL('/explorar?destaque=lancamentos')
    await expect(page.getByText('1 nota a gravar')).toBeVisible()
    // Off, a tap opens the title again.
    await film.click()
    await expect(page.getByRole('dialog', { name: 'Filme' })).toBeVisible()
    await expect(strip).toHaveCount(0)
    await page.keyboard.press('Escape')

    // On again, another list keeps it on, and "Vi sem nota" waits with it.
    await rate.click()
    // Filmes now filters the active Destaque. Leave it to rate the whole catalog.
    await page
      .getByRole('navigation', { name: 'Destaques' })
      .getByRole('link', { name: 'Lançamentos' })
      .click()
    await expect(page).toHaveURL('/explorar?avaliar=1')
    await page.getByRole('link', { name: /^Filmes/ }).click()
    await expect(page).toHaveURL('/explorar?avaliar=1&tipo=filme')
    await expect(page.getByText('1 nota a gravar')).toBeVisible()
    const farol = page.getByRole('link', { name: /^O Farol de Areia/ })
    await farol.click()
    await strip.getByRole('button', { name: 'Vi sem nota' }).click()
    await expect(
      page.getByText('1 nota · 1 vista sem nota, a gravar'),
    ).toBeVisible()
    await rate.click()
    await expect(page).toHaveURL('/explorar?tipo=filme')
    await snap(page, info, 'dar-notas-desligado-com-rascunho')
    await page.getByRole('button', { name: 'Pronto' }).click()
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '1 nota salva e 1 título visto sem nota.' }),
    ).toBeVisible()
    // Saved off, it stays off, and the bar goes.
    await expect(page).toHaveURL(/\/explorar\?tipo=filme&feito=1&vistos=1$/)
    await expect(page.getByRole('button', { name: 'Pronto' })).toHaveCount(0)
    await expect(farol).toHaveAccessibleName(/, Já vi$/)
  },
)

// From another page Dar notas starts at "Não vi" (#1977), a filter as any
// other: taking it off brings back the films she rated (#3174).
test('Dar notas from another page starts at Não vi, and taking it off sticks', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/galeria/avaliar?q=farol')
  await expect(page).toHaveURL('/explorar?avaliar=1&q=farol&visto=nao')
  const farol = posters(page).getByRole('link', { name: /O Farol de Areia/ })
  await expect(rateChip(page)).toHaveAttribute('aria-current', 'true')
  await expect(farol).toHaveCount(0)
  const only = page
    .locator('[data-chip-row]')
    .getByRole('link', { name: /^Não vi/ })
  await expect(only).toHaveAttribute('aria-current', 'true')
  await reactHydrated(only)
  await only.click()
  await expect(page).toHaveURL('/explorar?avaliar=1&q=farol')
  await expect(farol).toBeVisible()
  await page.reload()
  await expect(farol).toBeVisible()
  // The Sagas are in Importar, where an old link of theirs leads.
  await page.goto('/explorar?avaliar=1&sagas=sim')
  await expect(page).toHaveURL('/meu-gosto/importar')
  await expect(section(page, 'Viu uma saga? Marque de uma vez')).toBeVisible()
})

// The service logos, now in the "Onde assistir" chip's menu (#1478), the
// offer types and the year shortcuts (#1177). Bruno's Casa has no Serviço,
// so the menu has the most common of Brazil. As Horas Lentas and Guardiões:
// Hora Final are on Netflix by subscription. Google Play only rents As Horas
// Lentas. Today is 2026 and the fixture has no film from 2025.
test('a logo turns its service on, and the offer type says what counts', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/explorar')
  const menu = page.getByRole('menu', { name: 'Onde assistir' })
  const hours = page.getByRole('link', { name: 'As Horas Lentas (2021)' })

  await pick(page, 'Onde assistir', 'Netflix')
  await expect(page).toHaveURL(/\/explorar\?servico=8$/)
  await expect(posters(page)).toHaveCount(3)
  await expect(hours).toBeVisible()
  for (const name of ['Guardiões: Hora Final (2026)', 'Luzes do Porto (2026)'])
    await expect(page.getByRole('link', { name })).toBeVisible()
  await snap(page, info, 'galeria-servicos')
  await pick(page, 'Onde assistir', 'Netflix , incluído')
  await expect(page).toHaveURL(/\/explorar\?sem-servico=8$/)
  await pick(page, 'Onde assistir', 'Netflix , excluído')
  await expect(page).toHaveURL(/\/explorar$/)
  await expect(menu).toBeHidden()

  // Only for rent on Google Play: out until "Aluguel" counts.
  await pick(page, 'Onde assistir', 'Google Play Filmes')
  await expect(page).toHaveURL(/\/explorar\?servico=3$/)
  await expect(page.getByText('Nenhum título com esses filtros')).toBeVisible()
  await openSheet(page)
  const services = await openPage(page, 'Onde assistir')
  const offers = services.getByRole('group', { name: 'O que conta no serviço' })
  await offers.getByRole('button', { name: /^Aluguel/ }).click()
  await snap(page, info, 'galeria-oferta')
  await services.getByRole('button', { name: /^Ver até \d+ títulos$/ }).click()
  await expect(page).toHaveURL(
    /\/explorar\?servico=3&oferta=assinatura%2Cgratis%2Caluguel$/,
  )
  await expect(hours).toBeVisible()
  await expect(
    page.getByRole('button', {
      name: 'Tirar Conta: assinatura, grátis e aluguel',
    }),
  ).toBeVisible()

  await page.goto('/explorar?ano=passado')
  await expect(page.getByText('Nenhum título com esses filtros')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Tirar Lançados no ano passado' }),
  ).toBeVisible()
})

// The rating mode (#569): Bruno rates for a Pessoa of this test alone, who
// has no Nota (each project has its own, as they share the server): five
// Notas, written by one Pronto, show on her page. Seen is said with a Nota
// (#1542): the strip has no "Vi, sem nota".
test('the rating mode writes five Notas in one Pronto', async ({
  page,
}, info) => {
  const name = ownName('Alex')
  const slug = name.toLowerCase().replace(' ', '-')
  await addPerson(name)
  await loginAsBruno(page)
  await page.goto(`/galeria/avaliar?pessoa=${slug}`)

  await expect(page.getByText(`Avaliando como ${name}`)).toBeVisible()
  await expect(
    page.getByText('Mais 20 notas e a gente começa a acertar'),
  ).toBeVisible()
  const buttons = page
    .getByRole('list', { name: 'Títulos' })
    .getByRole('button')
  const titles: string[] = []
  // Tapped before the page hydrates, a poster does nothing: tap again.
  for (const [i, key] of ['4', '3', '5', '2', '1'].entries()) {
    const label = (await buttons.nth(i).getAttribute('aria-label')) ?? ''
    titles.push(label.replace(/ \(\d{4}\).*$/, ''))
    await expect(async () => {
      await buttons.nth(i).click()
      await expect(page.getByRole('dialog', { name: /^Nota de / })).toBeVisible(
        {
          timeout: 1000,
        },
      )
    }).toPass()
    await page.keyboard.press(key)
  }
  await expect(page.getByRole('button', { name: 'Vi, sem nota' })).toHaveCount(
    0,
  )
  await expect(page.getByText('5 notas a gravar')).toBeVisible()
  await snap(page, info, 'galeria-avaliar')

  await page.getByRole('button', { name: 'Pronto' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: '5 notas salvas.' }),
  ).toBeVisible()
  await expect(
    page.getByText('Mais 15 notas e a gente começa a acertar', { exact: true }),
  ).toBeVisible()
  // Written, nothing waits: the bar at the foot is gone.
  await expect(page.getByText('5 notas a gravar')).toHaveCount(0)

  await page.goto(`/pessoas/${slug}`)
  await section(page, 'Notas').getByText('Ver as Notas, uma a uma').click()
  for (const title of titles)
    await expect(
      section(page, 'Notas').getByRole('listitem').filter({ hasText: title }),
    ).toBeVisible()
})

/** Four stars on the open strip by keyboard (#2964): an arrow goes from the
 * heading onto the stars and walks them half by half. */
async function giveFourByKeyboard(page: Page, info: TestInfo) {
  const half = (stars: string) =>
    page
      .getByRole('dialog', { name: /^Nota de / })
      .getByRole('button', { name: `${stars} de 5 estrelas`, exact: true })
  await page.keyboard.press('ArrowRight')
  await expect(half('0,5')).toBeFocused()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowLeft')
  await expect(half('4,5')).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await snap(page, info, 'galeria-avaliar-estrelas')
  await page.keyboard.press('Enter')
}

test('the Nota sheet opens film details and returns with its draft', async ({
  page,
}, info) => {
  const name = ownName('Detalhes')
  const email = `${name.toLowerCase().replace(' ', '.')}@example.org`
  await addOwner(name, email)
  await loginAs(page, email)
  await page.goto('/explorar?ordem=nota')
  await page.getByRole('link', { name: 'Dar notas' }).click()

  const films = posters(page).locator('[data-card-title]')
  await expect(async () => {
    await films.nth(0).click()
    await expect(page.getByRole('dialog', { name: /^Nota de / })).toBeVisible({
      timeout: 1000,
    })
  }).toPass()

  await giveFourByKeyboard(page, info)
  await films.nth(1).click()
  await expect(page.getByRole('dialog', { name: /^Nota de / })).toBeVisible()
  const nota = page.getByRole('dialog', { name: /^Nota de / })
  await nota.getByRole('button', { name: 'Ver detalhes' }).click()

  const details = page.getByRole('dialog').filter({
    has: page.getByRole('link', { name: 'Abrir página' }),
  })
  await expect(details).toBeVisible()
  await details.getByRole('button', { name: 'Fechar' }).click()

  await expect(nota).toBeVisible()
  await nota
    .getByRole('button', { name: '3,5 de 5 estrelas', exact: true })
    .click()
  await expect(page.getByText('2 notas a gravar')).toBeVisible()
  await page.getByRole('button', { name: 'Pronto' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: '2 notas salvas.' }),
  ).toBeVisible()
  await page.reload()
  for (const [index, value] of ['4', '3,5'].entries()) {
    await films.nth(index).click()
    await expect(nota).toContainText(name)
    await expect(
      nota.getByRole('button', {
        name: value + ' de 5 estrelas',
        exact: true,
      }),
    ).toHaveAttribute('aria-pressed', 'true')
    await nota.getByRole('button', { name: 'Fechar' }).click()
    await expect(films.nth(index)).toBeFocused()
  }
})

// Rating for a child (#1102): from her page, the parent narrows the
// Galeria to the films rated up to 12 and a minimum of votes, and the way back still
// says her name; each filter has a chip that takes it out.
test('the rating mode keeps the Pessoa after a filter, and Classificação até has a chip', async ({
  page,
}, info) => {
  const name = `Luna ${info.project.name}`
  const slug = `luna-${info.project.name}`
  await addPerson(name)
  await loginAsBruno(page)
  await page.goto(`/pessoas/${slug}`)
  const rate = page
    .getByRole('link', { name: `Dar notas como ${name}` })
    .first()
  await reactHydrated(rate)
  await rate.click()
  await expect(page).toHaveURL(
    new RegExp(`/explorar\\?avaliar=1&pessoa=${slug}$`),
  )
  const back = page.locator('a[data-back]')
  await expect(back).toHaveText(name)

  // Explorar's bar (#1508): the quick chips and Filtros.
  await openSheet(page)
  const more = await openPage(page, 'Votos e classificação')
  await more.getByRole('button', { name: '12 anos', exact: true }).click()
  await more.getByRole('button', { name: '10 mil ou mais' }).click()
  await more
    .getByRole('button', { name: /^Ver \d+ (filmes?|títulos?)$/ })
    .click()
  await expect(page).toHaveURL(/[?&]classificacao=12(&|$)/)
  await expect(page).toHaveURL(/[?&]votos=10000(&|$)/)
  await expect(page).toHaveURL(new RegExp(`[?&]pessoa=${slug}(&|$)`))
  await expect(back).toHaveText(name)
  await expect(
    page.getByRole('button', { name: 'Tirar Até 12 anos' }),
  ).toBeVisible()
  await snap(page, info, 'galeria-avaliar-classificacao')

  await page.getByRole('button', { name: 'Tirar 10 mil+ votos' }).click()
  await expect(page).not.toHaveURL(/[?&]votos=/)
  await expect(page).toHaveURL(new RegExp(`[?&]pessoa=${slug}(&|$)`))
  await expect(back).toHaveText(name)
  await expect(
    page.getByRole('button', { name: 'Tirar 10 mil+ votos' }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: 'Tirar Até 12 anos' }),
  ).toBeVisible()

  // Opened from a link, with no way in the app knows: back to her page.
  await page.goto(`/galeria/avaliar?classificacao=12&pessoa=${slug}`)
  await expect(back).toHaveText(name)
  await expect(back).toHaveAttribute('href', `/pessoas/${slug}`)
})

// Leaving the rating mode with a draft (#968): a tab asks first, and
// staying keeps the draft; grading keeps the page where it was and the
// poster its title; a "Não vi" film stays out on the next visit.
test('the rating mode asks before a tab takes the draft away', async ({
  page,
}, info) => {
  const name = `Lia ${info.project.name}`
  const slug = `lia-${info.project.name}`
  await addPerson(name)
  await loginAsBruno(page)
  await page.goto(`/galeria/avaliar?pessoa=${slug}`)
  const buttons = page
    .getByRole('list', { name: 'Títulos' })
    .getByRole('button')
  const strip = page.getByRole('dialog', { name: /^Nota de / })
  await expect(async () => {
    await buttons.nth(1).click()
    await expect(strip).toBeVisible({ timeout: 1000 })
  }).toPass()
  // The poster stays where it was on the screen (#968). The page's own
  // scroll may change: the count above the grid moves into the bar with
  // the first Nota of the draft (#1558), and the browser's scroll
  // anchoring keeps the posters in place.
  const before = (await buttons.nth(1).boundingBox())?.y ?? 0
  await strip
    .getByRole('button', { name: '4 de 5 estrelas', exact: true })
    .click()
  await expect(buttons.nth(1)).toHaveAccessibleName(
    /, Já vi · 4 de 5 estrelas$/,
  )
  expect(
    Math.abs(((await buttons.nth(1).boundingBox())?.y ?? 0) - before),
  ).toBeLessThan(2)
  await expect(buttons.nth(1)).toContainText(/\S/)
  await expect(
    page.getByText(
      'Mais 20 notas e a gente começa a acertar. 1 nota esperando o Pronto',
    ),
  ).toBeVisible()

  // Leaving by a link (the way back: the tabs hide under the action bar on
  // a phone, and the app has no footer, #1537): the route asks (the link
  // goes through the router, #995), and staying keeps the draft.
  const away = page.locator('a[data-back]')
  const asked: string[] = []
  page.once('dialog', (dialog) => {
    asked.push(dialog.type())
    void dialog.dismiss()
  })
  await away.click()
  await expect.poll(() => asked).toEqual(['confirm'])
  await expect(page).toHaveURL(/\/explorar\?avaliar=1/)
  await expect(page.getByText('1 nota a gravar')).toBeVisible()

  // A "Não vi" film is not back on the next visit.
  const first = (await buttons.nth(0).getAttribute('aria-label')) ?? ''
  await buttons.nth(0).click()
  await strip.getByRole('button', { name: 'Não vi' }).click()
  await expect(page.getByRole('button', { name: first })).toHaveCount(0)

  page.once('dialog', (dialog) => void dialog.accept())
  await away.click()
  await expect(page).toHaveURL(new RegExp(`/pessoas/${slug}$`))
  await page.goto(`/galeria/avaliar?pessoa=${slug}`)
  await expect(buttons.first()).toBeVisible()
  await expect(page.getByRole('button', { name: first })).toHaveCount(0)
})

// The stars of the poster's sheet (#562, #2968): a Dono of this test alone (each project has
// its own, as they share the server) rates a film she has not seen 8 from
// the grid. The poster wears the stamp, Meu gosto lists the Nota, and with
// "Não vi" on, the film leaves the grid on reload.
test('a poster’s stars write a Nota of 8 and stamp the poster', async ({
  page,
}, info) => {
  const email = `gal-${info.project.name}@example.org`
  await addOwner(`Gal ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto('/explorar?visto=nao')

  const poster = posters(page).first()
  const label =
    (await poster.getByRole('link').first().getAttribute('aria-label')) ?? ''
  const title = label.replace(/ \(\d{4}\).*$/, '')
  const menu = await cardMenu(page, poster)
  await menu
    .getByRole('button', { name: '4 de 5 estrelas', exact: true })
    .click()
  // The write is a commit to filmes-dados: slow on a busy machine.
  await expect(
    poster.getByRole('link', { name: /Já vi · 4 de 5 estrelas/ }),
  ).toBeVisible({
    timeout: 15_000,
  })
  await snap(page, info, 'galeria-ja-vi')
  // The sheet is still open, and takes back what she has just said.
  const undo = menu.getByRole('button', { name: 'Desfazer' })
  await expect(undo).toBeVisible()
  await page.context().setOffline(true)
  await undo.click()
  const pending = page.getByRole('complementary', {
    name: 'Alterações pendentes',
  })
  await expect(pending).toContainText('Desfazer')
  await pending.getByRole('button', { name: 'Descartar' }).click()
  await page.context().setOffline(false)
  await expect(pending).toHaveCount(0)

  await page.reload()
  await expect(page.getByRole('link', { name: label })).toHaveCount(0)

  await page.goto('/meu-gosto?aba=notas')
  const row = section(page, 'Notas').getByRole('listitem').filter({
    hasText: title,
  })
  await expect(row.getByText('4 de 5 estrelas', { exact: true })).toBeVisible()
})

// Filmes / Séries (#531): a Dono of this test alone switches to the Séries
// de TV, which are the fixture's six, and rates Vila Serena 9 from its
// poster: a Nota of the show, on Meu gosto like a film's.
test('the Séries list the fixture’s shows, and a poster’s stars write a show Nota', async ({
  page,
}, info) => {
  const email = `gal-series-${info.project.name}@example.org`
  await addOwner(`Gal Series ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto('/explorar')

  await page
    .getByRole('navigation', { name: 'Tipo de título' })
    .getByRole('link', { name: 'Séries' })
    .click()
  await expect(page).toHaveURL(/\/explorar\?tipo=serie$/)
  await expect(resultCount(page)).toHaveText(`${showCount} títulos`)
  const shows = page.getByRole('list', { name: 'Séries' }).getByRole('listitem')
  await expect(shows).toHaveCount(showCount)
  const vila = shows.filter({
    has: page.getByRole('link', { name: 'Vila Serena (2019)' }),
  })
  await expect(vila).toHaveCount(1)
  await snap(page, info, 'galeria-series')

  await (
    await cardMenu(page, vila)
  )
    .getByRole('button', { name: '4,5 de 5 estrelas', exact: true })
    .click()
  // The write is a commit to filmes-dados: slow on a busy machine.
  await expect(
    vila.getByRole('link', {
      name: /3 temporadas, IMDb 8,4, Já vi · 4,5 de 5 estrelas/,
    }),
  ).toBeVisible({
    timeout: 15_000,
  })

  await page.goto('/meu-gosto?aba=notas')
  const row = section(page, 'Notas').getByRole('listitem').filter({
    hasText: 'Vila Serena',
  })
  await expect(
    row.getByText('4,5 de 5 estrelas', { exact: true }),
  ).toBeVisible()
})

// Filmes, Séries and Anime (#2713, #3172): no kind on mixes them, each
// poster opening its own page; Anime is the fixture's Japanese animation, a
// film and a show.
test('with no kind on, films and séries mix, each poster opens its own page, and Anime picks the anime', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar?votos=50000')
  const kinds = page.getByRole('navigation', { name: 'Tipo de título' })
  await expect(kinds.getByRole('link')).toHaveText([
    'Filmes',
    'Séries',
    'Anime',
  ])
  await expect(kinds.locator('[aria-current]')).toHaveCount(0)
  await expect(posters(page)).toHaveCount(5)
  await expect(
    posters(page).getByRole('link', { name: /^Vila Serena \(2019\)/ }),
  ).toHaveAttribute('href', '/serie/tt9050701')
  await expect(
    posters(page).getByRole('link', { name: /^Pequenos Milagres \(2019\)/ }),
  ).toHaveAttribute('href', '/filme/tt9000601')

  await page.goto('/explorar')
  const anime = kinds.getByRole('link', { name: 'Anime', exact: true })
  await reactHydrated(anime)
  await anime.click()
  await expect(page).toHaveURL(/\/explorar\?tipo=anime$/)
  await expect(resultCount(page)).toHaveText('2 títulos')
  await expect(
    posters(page).getByRole('link', { name: /^Pequenos Espíritos/ }),
  ).toHaveAttribute('href', '/serie/tt9271302')
  await expect(
    posters(page).getByRole('link', { name: /^Lanterna do Vale/ }),
  ).toHaveAttribute('href', '/filme/tt9271301')
})

// An anime is called Anime on its card and its page, a series with its
// seasons (#3188); its page is still a film's or a series'.
test('an anime says Anime on its card and on its page', async ({ page }) => {
  await loginAsBruno(page)
  await page.goto('/explorar?tipo=anime')
  await expect(
    posters(page).getByRole('link', {
      name: 'Lanterna do Vale (2018), Anime, 1h35',
    }),
  ).toBeVisible()
  await expect(
    posters(page).getByRole('link', {
      name: /^Pequenos Espíritos \(2020\), Anime/,
    }),
  ).toBeVisible()

  await page.goto('/filme/tt9271301')
  await expect(page.getByText(/^Anime · 2018 · 1h35/)).toBeVisible()
  await page.goto('/serie/tt9271302')
  await expect(page.getByText(/^Anime · .*2020–2021/)).toBeVisible()
})

// Three taps per kind, and the kinds combine (#3172): the fixture has 6
// séries, and an anime film and an anime show.
test(
  'three taps on a kind include it, exclude it and take it off, and the kinds combine',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    const kinds = page.getByRole('navigation', { name: 'Tipo de título' })
    const kind = (name: string, state = '') =>
      kinds.getByRole('link', { name: new RegExp(`^${name}\\s*${state}$`) })
    await reactHydrated(kind('Séries'))

    await kind('Séries').click()
    await expect(kind('Séries', ', incluído')).toHaveAttribute(
      'aria-current',
      'page',
    )
    await expect(resultCount(page)).toHaveText(`${showCount} títulos`)

    // The union of the included: the anime film comes in.
    await kind('Anime').click()
    await expect(page).toHaveURL(/tipo=serie%2Canime$/)
    await expect(resultCount(page)).toHaveText(`${showCount + 1} títulos`)

    // Less the excluded, by the keyboard.
    await kind('Anime', ', incluído').press('Enter')
    await expect(page).toHaveURL(/tipo=serie&sem-tipo=anime$/)
    await expect(resultCount(page)).toHaveText(`${showCount - 1} títulos`)
    const out = kind('Anime', ', excluído')
    await expect(out.getByText('Anime')).toHaveCSS(
      'text-decoration-line',
      'line-through',
    )
    await snap(page, info, 'tipos-serie-sem-anime')
    await openSheet(page, 'Filtros')
    await sheet(page, 'Filtros')
      .getByRole('button', { name: `Ver ${showCount - 1} séries` })
      .click()

    // Remembered: back to the combination, not to one kind.
    await page.goto('/explorar')
    await expect(page).toHaveURL(/tipo=serie&sem-tipo=anime$/)
    await reactHydrated(out)
    await expect(out).toBeInViewport({ ratio: 1 })
    await out.click()
    await expect(page).toHaveURL(/explorar\?tipo=serie$/)
    await expect(kind('Anime')).toBeVisible()
  },
)

// "Minha lista" (#566, #2968): a Dono of this test alone puts the first film of the
// grid on her Lista do Finder from the poster's sheet; "Na minha
// lista" shows it; taking it off, it leaves that filter.
test('“Minha lista” puts a film on her list and takes it off', async ({
  page,
}, info) => {
  const email = `lia-${info.project.name}@example.org`
  await addOwner(`Lia ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto('/explorar')

  const poster = posters(page).first()
  const label =
    (await poster.getByRole('link').first().getAttribute('aria-label')) ?? ''
  const toggle = (await cardMenu(page, poster)).getByRole('button', {
    name: 'Minha lista',
  })
  await toggle.click()
  // The write is a commit to filmes-dados: slow on a busy machine.
  await expect(toggle).toHaveAttribute('aria-pressed', 'true', {
    timeout: 15_000,
  })
  await snap(page, info, 'galeria-minha-lista')

  await page.goto('/explorar?lista=sim')
  await expect(posters(page)).toHaveCount(1)
  const listed = posters(page).first()
  await expect(listed.getByRole('link', { name: label })).toBeVisible()
  const off = (await cardMenu(page, listed)).getByRole('button', {
    name: 'Minha lista',
  })
  await off.click()
  await expect(off).toHaveAttribute('aria-pressed', 'false', {
    timeout: 15_000,
  })

  await page.reload()
  await expect(page.getByRole('link', { name: label })).toHaveCount(0)
})

// The Indicação (#567): a Dono of this test alone opens a Session, and
// from the whole grid nominates a film that passes for her but is not on
// it; the Cartaz says she nominated it. Each attempt is a Dono of its
// own: a retry's Session would be a second one in her menu, on the same
// day and with the same Presentes.
test('a poster nominates a film for her open Session', async ({
  page,
}, info) => {
  const name = `Nina ${info.project.name} ${info.retry}`
  const slug = `nina-${info.project.name}-${info.retry}`
  const email = `${slug}@example.org`
  await addOwner(name, email)
  const opened = await engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono'], count: 2 }), {
      owner: slug,
    }),
  )
  const wider = await engineRun((engine) =>
    engine.run(recommend({ attendees: [slug], count: 6 })),
  )
  const shown = new Set(opened.films.map((f) => f.id))
  const film = wider.films.find((f) => !shown.has(f.id))
  if (!film) throw new Error('Expected a film off the Session')
  await loginAs(page, email)
  await page.goto('/explorar')

  const poster = posters(page).filter({
    has: page.locator(`a[href="/filme/${film.id}"]`),
  })
  // The grid grows as it scrolls: down to the film.
  await scrollUntil(page, () => expect(poster).toBeVisible({ timeout: 500 }))
  await poster.scrollIntoViewIfNeeded()
  await (
    await cardMenu(page, poster)
  )
    .getByRole('button', { name: /^Sessão de / })
    .click()
  // The redo is a commit to filmes-dados: slow on a busy machine.
  await expect(notice(page)).toHaveText(/ entrou na Sessão\.$/, {
    timeout: 15_000,
  })
  await snap(page, info, 'galeria-indicar')

  // Her own Indicação names her "você" (#935).
  await page.goto(`/sessoes/${opened.session.id}`)
  await expect(page.getByText('indicado por você')).toBeVisible()
})

test.describe('before the page wakes up', () => {
  // The service worker would answer the scripts past the test's hold.
  test.use({ serviceWorkers: 'block' })

  test(
    'the chips she scrolled stay where she left them',
    { tag: '@layout' },
    async ({ page, isMobile }) => {
      test.skip(
        !isMobile,
        'the chips are one row that scrolls on the phone only',
      )
      await loginAsBruno(page)
      const scripts = Promise.withResolvers<void>()
      await page.route('**/assets/*.js', async (route) => {
        await scripts.promise
        await route.continue()
      })
      await page.goto('/explorar?ordem=nota', { waitUntil: 'commit' })
      const row = page.locator('[data-chip-row]')
      const top = row.getByRole('link', { name: 'Top 250' })
      // The row only scrolls once its styles are here.
      const scrolled = () => row.evaluate((node) => node.scrollLeft)
      await expect(async () => {
        await top.scrollIntoViewIfNeeded()
        expect(await scrolled()).toBeGreaterThan(0)
      }).toPass()
      const left = await scrolled()
      // Every place the row passes by: one it leaves at once still loses a tap.
      const places = await row.evaluateHandle((node) => {
        const seen: number[] = []
        node.addEventListener('scroll', () => seen.push(node.scrollLeft))
        return seen
      })

      scripts.resolve()
      await reactHydrated(top)
      await top.click()
      await expect(page).toHaveURL(/\/explorar\?maior_nota=sim&ordem=nota$/)
      await expect(top).toHaveAttribute('aria-current', 'page')
      const seen = await places.jsonValue()
      expect(Math.min(left, ...seen)).toBe(left)
    },
  )
})

test('Avaliar records a saga and refreshes the child’s Nota count', async ({
  page,
}, info) => {
  const name = ownName('Luna')
  const slug = name.toLowerCase().replace(' ', '-')
  await addPerson(name)
  await loginAsBruno(page)
  await page.goto(`/pessoas/${slug}`)
  const age = section(page, 'Idade')
  await reactHydrated(age.getByLabel(/Ano em que nasceu/u))
  await age.getByLabel(/Ano em que nasceu/u).fill('2016')
  await expect(age.getByLabel(/Ano em que nasceu/u)).toHaveValue('2016')
  await age.getByRole('button', { name: 'Salvar' }).click()
  await expect(age).toContainText('tem 9 anos')
  await page.goto(`/galeria/avaliar?pessoa=${slug}`)
  await expect(
    page.getByText('Mais 20 notas e a gente começa a acertar'),
  ).toBeVisible()
  // The Sagas are a shelf of the page (#1508), not a block on top.
  await expect(section(page, 'Viu uma saga? Marque de uma vez')).toHaveCount(0)
  await page
    .getByRole('navigation', { name: 'Destaques' })
    .getByRole('link', { name: 'Sagas' })
    .click()
  await expect(page).toHaveURL(new RegExp(`[?&]pessoa=${slug}.*&sagas=sim`))
  const picker = section(page, 'Viu uma saga? Marque de uma vez')
  const cover = picker.getByRole('button', {
    name: 'Trilogia do Cais, 4 filmes',
  })
  await reactHydrated(cover)
  await snap(page, info, 'avaliar-saga-capas')
  await cover.click()
  // The saga opens in its sheet (#1513): the covers all marked, two
  // unmarked, then one Nota and one Pular.
  const sheet = page.getByRole('dialog', { name: 'Trilogia do Cais' })
  await expect(sheet.getByText('4 de 4 marcados')).toBeVisible()
  await sheet.getByRole('button', { name: /^Cais 3 \(/u }).click()
  await sheet.getByRole('button', { name: /^Cais: Origens/u }).click()
  await expect(sheet.getByText('2 de 4 marcados')).toBeVisible()
  await expect(page.getByText('2 filmes da saga a gravar')).toBeAttached()
  await snap(page, info, 'avaliar-saga-folha')
  await sheet.getByRole('button', { name: 'Próximo' }).click()
  await sheet
    .getByRole('button', { name: '4 de 5 estrelas', exact: true })
    .click()
  await snap(page, info, 'avaliar-saga-nota')
  await sheet.getByRole('button', { name: 'Pular' }).click()
  await sheet.getByRole('button', { name: 'Gravar', exact: true }).click()
  await expect(sheet).toBeHidden()
  await expect(
    page.getByRole('status').filter({ hasText: 'de Trilogia do Cais' }),
  ).toHaveText('2 filmes de Trilogia do Cais marcados como vistos.')
  await expect(
    page.getByText('Mais 19 notas e a gente começa a acertar'),
  ).toBeVisible()
  const view = await engineRun((engine) => engine.run(personView(slug)))
  expect(view.ratings).toHaveLength(1)
})

test('two offline gallery tabs preserve both ratings and require a choice after a conflicting retry', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'two tabs')
  await addOwner('Raissa', 'raissa-tabs@example.org')
  await loginAs(page, 'raissa-tabs@example.org')
  const other = await context.newPage()
  for (const tab of [page, other]) {
    await tab.goto('/explorar?visto=nao')
    await (
      await cardMenu(tab, posters(tab).first())
    )
      .getByRole('button', { name: '4 de 5 estrelas', exact: true })
      .waitFor()
  }
  // Two tabs at rest leave the browser at rest: what one writes to the
  // storage never comes back from the other (#3788).
  await page.evaluate(() => {
    const heard = window as { heard?: number }
    heard.heard = 0
    window.addEventListener('storage', () => heard.heard!++)
  })
  await other.evaluate(() => localStorage.setItem('finder-e2e', '1'))
  await expect
    .poll(() => page.evaluate(() => (window as { heard?: number }).heard))
    .toBeGreaterThan(0)
  expect(
    await page.evaluate(() => (window as { heard?: number }).heard),
  ).toBeLessThan(5)
  await context.setOffline(true)
  await Promise.all([
    page.getByRole('button', { name: '4 de 5 estrelas', exact: true }).click(),
    other.getByRole('button', { name: '3 de 5 estrelas', exact: true }).click(),
  ])
  const pending = page.getByRole('complementary', {
    name: 'Alterações pendentes',
  })
  const retry = pending.getByRole('button', { name: 'Enviar alteração' })
  await expect(retry).toHaveCount(2)
  await snap(page, info, 'galeria-duas-pendentes')
  await other.close()
  await context.setOffline(false)
  await expect(retry).toHaveCount(0)
  await expect(pending).toContainText(/No servidor · [34] de 5 estrelas/)
  await snap(page, info, 'galeria-conflito')
  await pending.getByText('Manter a do servidor').click()
  await expect(pending).toHaveCount(0)
})

test(
  'enlarged catalog keeps the full title and returns from filters',
  { tag: '@layout' },
  async ({ page, isMobile }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?q=Labirinto')
    const card = page
      .getByRole('link', { name: /^Labirinto de Espelhos/ })
      .first()
    const more = page.getByRole('button', { name: /^Filtros/ })
    await reactHydrated(more)
    for (const width of isMobile ? [390, 320] : [1280]) {
      await sizeText(page, width, 720, 150)
      await info.attach('catalog-' + width, {
        body: await card.ariaSnapshot(),
        contentType: 'text/plain',
      })
      await expect(card).toBeVisible()
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await snap(page, info, 'long-title-' + width + '-' + colorScheme)
      }
      if (isMobile) await more.tap()
      else await more.press('Enter')
      const panel = sheet(page, 'Filtros')
      await expect(panel).toBeVisible()
      await snap(page, info, 'filters-' + width)
      if (isMobile) await panel.getByRole('button', { name: 'Fechar' }).tap()
      else await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
      await expect(more).toBeFocused()
      await snap(page, info, 'filters-return-' + width)
    }
  },
)

test(
  'catalog remembers each kind and ignores links and title searches',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar?q=ci&ordem=ano')
    await reactHydrated(
      page.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
    )
    await expect(
      page.getByRole('navigation', { name: 'Destaques' }),
    ).toHaveCount(0)
    await pick(page, 'Gênero', 'Drama')
    await expect(page).toHaveURL(/q=ci&genero=Drama&ordem=ano$/)
    await page.goto('/explorar?genero=Comedy')
    await openSheet(page, 'Filtros')
    const more = sheet(page, 'Filtros')
    await more.getByRole('button', { name: /^Ver \d+ títulos?$/ }).click()
    await expect(more).toBeHidden()
    await page.goto('/explorar')
    await expect(page).toHaveURL(/explorar\?genero=Drama&ordem=ano$/)
    await page.getByRole('link', { name: 'Séries', exact: true }).click()
    await expect(page).toHaveURL(/explorar\?tipo=serie$/)
    const unseen = page.getByRole('link', { name: /^Não vi/ })
    await page.getByRole('link', { name: 'Já vi', exact: true }).click()
    await page.getByRole('link', { name: /^Já vi\s*, incluído$/ }).click()
    await expect(page).toHaveURL(/visto=nao/)
    await page.goto('/explorar')
    await expect(page).toHaveURL(/tipo=serie&visto=nao$/)
    await unseen.click()
    await expect(page).toHaveURL(/tipo=serie$/)
    // A combination has a slot of its own, apart from no kind at all
    // (#2713, #3172).
    const series = page.getByRole('link', { name: /^Séries/ })
    await series.click()
    await expect(page).toHaveURL(/explorar\?sem-tipo=serie$/)
    await series.click()
    await expect(page).toHaveURL(/explorar\?genero=Drama&ordem=ano$/)
  },
)

test(
  'three taps on a value include it, exclude it and take it off',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    await openSheet(page, 'Filtros')
    const threeTaps = async (facet: Locator, name: string) => {
      const value = facet.getByRole('button', { name: new RegExp(`^${name}`) })
      for (const [state, says] of [
        ['include', `${name} , incluído`],
        ['exclude', `${name} , excluído`],
        ['none', name],
      ] as const) {
        await value.click()
        await expect(value).toHaveAttribute('data-state', state)
        // The browser puts a space before a visually hidden word.
        await expect(value).toHaveAccessibleName(says)
      }
    }
    const more = sheet(page)
    const hint = more.getByText('Toque uma vez para querer')
    await expect(hint).toBeVisible()
    await threeTaps(more, 'Ano passado')
    // The first exclusion on this device puts the line away (#3176).
    await expect(hint).toHaveCount(0)
    const lists = await openPage(page, 'Prêmios e listas')
    await threeTaps(lists, 'Palma de Ouro')
    await threeTaps(lists, 'Na minha lista')
    await lists.getByRole('button', { name: 'Voltar' }).click()
    // A filter of one value lets the other one go (#3175).
    const limits = await openPage(page, 'Votos e classificação')
    await threeTaps(limits, '12 anos')
    await threeTaps(limits, '10 mil ou mais')
    await limits.getByRole('button', { name: 'Voltar' }).click()
    // Every title, and any Lançamento that joined the Catálogo when another
    // spec read the list (#2459).
    await more.getByRole('button', { name: /^Ver \d+ títulos$/ }).click()
    await expect(more).toBeHidden()
    await expect(page).toHaveURL(/\/explorar$/)
  },
)

// #3175: one Ano, and the second tap of the filters of one value.
test(
  'the years add up in one Ano, and a second tap turns a limit over',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?ordem=titulo')
    await openSheet(page, 'Filtros')
    const more = sheet(page, 'Filtros')
    const tap = async (where: Locator, name: string, times = 1) => {
      const value = where.getByRole('button', { name: new RegExp(`^${name}`) })
      for (let i = 0; i < times; i++) await value.click()
    }
    const years = more.getByRole('region', { name: 'Ano' })
    await tap(years, 'Este ano')
    await tap(years, 'anos 2010')
    await tap(years, 'Ano passado', 2)
    const limits = await openPage(page, 'Votos e classificação')
    await tap(limits, '100 mil ou mais', 2)
    await tap(limits, '10 anos', 2)
    await limits.getByRole('button', { name: 'Voltar' }).click()
    const lists = await openPage(page, 'Prêmios e listas')
    await tap(lists, 'Na minha lista', 2)
    await lists.getByRole('button', { name: 'Voltar' }).click()
    // Each row says what it has on, the excluded as "sem".
    await expect(
      more.getByRole('button', { name: /^Votos e classificação/ }),
    ).toContainText('Menos de 100 mil votos, Acima de 10 anos')
    await expect(
      more.getByRole('button', { name: /^Prêmios e listas/ }),
    ).toHaveAccessibleName(/sem Na minha lista/)
    await snap(page, info, 'filtros-ano-tres-toques')
    const apply = more.getByRole('button', { name: /^Ver \d+ títulos?$/ })
    const total = (await apply.innerText()).match(/\d+/)![0]
    await apply.click()
    await expect(page).toHaveURL(/[?&]decada=2010%2Ceste&sem-decada=passado/)
    await expect(page).toHaveURL(/[?&]sem-votos=100000(&|$)/)
    await expect(page).toHaveURL(/[?&]sem-classificacao=10(&|$)/)
    await expect(page).toHaveURL(/[?&]sem-lista=sim(&|$)/)
    await expect(resultCount(page)).toHaveText(
      new RegExp(`^${total} títulos?$`),
    )
    for (const name of [
      'Tirar Menos de 100 mil votos',
      'Tirar Acima de 10 anos',
      'Tirar sem Na minha lista',
    ])
      await expect(page.getByRole('button', { name })).toBeVisible()
    await snap(page, info, 'explorar-ano-tres-toques')

    // An address of before keeps its year and its decade (D23).
    await page.goto('/explorar?ano=este&decada=2010')
    await openSheet(page, 'Filtros')
    for (const name of ['Este ano', 'anos 2010'])
      await expect(
        more.getByRole('button', { name: new RegExp(`^${name}`) }),
      ).toHaveAttribute('data-state', 'include')
  },
)

test('catalog preferences survive a new tab and stay with their owner', async ({
  page,
  context,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar')
  const criterion = page.getByRole('link', { name: 'Criterion', exact: true })
  await reactHydrated(criterion)
  await criterion.click()
  await expect(page).toHaveURL(/curadoria=Q1204187$/)
  const other = await context.newPage()
  await other.goto('/explorar')
  await expect(other).toHaveURL(/curadoria=Q1204187$/)
  await other.close()
  await context.clearCookies()
  await loginAs(page, 'vera@example.org')
  await tab(page, 'Explorar').click()
  await expect(resultCount(page)).toHaveText(`${catalogSize} títulos`)
  await expect(criterion).toBeVisible()
  await expect(page).toHaveURL(/\/explorar$/)
})

test('catalog filters still work when the browser refuses storage', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage disabled', 'SecurityError')
      },
    })
  })
  await page.goto('/explorar?genero=Drama')
  const criterion = page.getByRole('link', { name: 'Criterion', exact: true })
  await reactHydrated(criterion)
  await criterion.click()
  await expect(page).toHaveURL(/genero=Drama&curadoria=Q1204187$/)
  await page.goto('/explorar')
  await expect(resultCount(page)).toHaveText(`${catalogSize} títulos`)
  await expect(page).toHaveURL(/\/explorar$/)
})

test(
  'a search lists the grid alone, with no Sugestões, and the first posters start under two header rows',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?q=norte')
    const input = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
    await reactHydrated(input)
    await expect(posters(page).first()).toBeVisible()
    await snap(page, info, 'header-search')
    await expect(page.getByText(/Sugestões/)).toHaveCount(0)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Explorar')
    // Spec #2709 D6: the search row, then the chip row, then the posters.
    const search = await page.getByRole('search').boundingBox()
    // From 560px the row has no box of its own: its chips wrap with Dar notas.
    const row = page.locator('[data-chip-row]')
    const chips = await (onPhone(page) ? row : row.locator('..')).boundingBox()
    const poster = await posters(page).first().boundingBox()
    expect(search && chips && poster).toBeTruthy()
    if (!search || !chips || !poster) return
    expect(chips.y).toBeGreaterThanOrEqual(search.y + search.height - 1)
    if ((page.viewportSize()?.width ?? 0) < 560) {
      // On the phone each is one row, and the posters come right under.
      expect(search.height).toBeLessThanOrEqual(56)
      expect(chips.height).toBeLessThanOrEqual(64)
      expect(poster.y - (chips.y + chips.height)).toBeLessThanOrEqual(32)
    }
  },
)

// Ordenar (#2942, map #2937 D12 to D14): beside Filtros over the chips, in
// Explorar and in Dar notas, with the order and the size of the posters,
// which this browser keeps.
const orderButton = (page: Page) =>
  page.getByRole('button', { name: /^Ordenar e exibir: / })

async function openOrder(page: Page) {
  const panel = page.getByRole('dialog', { name: 'Ordenar e exibir' })
  await expect(async () => {
    if (!(await panel.isVisible())) await orderButton(page).click()
    await expect(panel).toBeVisible({ timeout: 1000 })
  }).toPass()
  return panel
}

const postersInALine = (page: Page) =>
  page
    .getByRole('list', { name: /^(Títulos|Filmes)$/ })
    .evaluate(
      (list) => getComputedStyle(list).gridTemplateColumns.split(' ').length,
    )

test(
  'Ordenar stays in view beside Filtros wherever the chips are, in Explorar and in Dar notas',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const width = Math.min(page.viewportSize()!.width, 1280)
    // The narrowest phone, or the desktop as it is.
    if (width < 560) await page.setViewportSize({ width: 360, height: 740 })
    for (const path of ['/explorar', '/explorar?avaliar=1']) {
      await page.goto(path)
      await reactHydrated(orderButton(page))
      const row = page.locator('[data-chip-row]')
      const filters = page.getByRole('button', { name: /^Filtros/ })
      for (const at of [0, 0.5, 1]) {
        await row.evaluate((element, share) => {
          element.scrollLeft = element.scrollWidth * share
        }, at)
        await expect(orderButton(page)).toBeInViewport({ ratio: 1 })
        await expect(filters).toBeInViewport({ ratio: 1 })
      }
      const [search, filter, order] = await Promise.all(
        [page.getByRole('searchbox').first(), filters, orderButton(page)].map(
          (each) => each.boundingBox(),
        ),
      )
      for (const box of [search, filter, order]) {
        expect(box!.height).toBeGreaterThanOrEqual(44)
        expect(box!.width).toBeGreaterThanOrEqual(44)
        expect(Math.abs(box!.height - order!.height)).toBeLessThan(1)
        expect(Math.abs(box!.y - order!.y)).toBeLessThan(1)
      }
      await expect(
        page.locator('[data-chip-row]').getByText(/Mais votados/),
      ).toHaveCount(0)
      await snap(
        page,
        info,
        'ordenar' + (path.includes('avaliar') ? '-notas' : ''),
      )
    }
  },
)

/** The chip that is on in the row; with no kind on (#3172) none is, and the
 * row starts at its first. */
async function pickedChip(row: Locator, name?: string | RegExp) {
  if (!name) return row.getByRole('link').first()
  const chip = row.getByRole('link', { name, exact: true })
  await expect(chip).toHaveAttribute('aria-current', 'page')
  return chip
}

// #2970: one header for every Destaque. The search, Filtros, Ordenar and
// Dar notas (lit while she rates, #3174) stay where they are,
// whatever list is under them, and the chip she picked is whole.
test(
  'the header keeps its place in every Destaque, with the picked chip whole and posters on the first screen',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const phone = page.viewportSize()!.width < 560
    if (phone) await page.setViewportSize({ width: 390, height: 844 })
    const spots: Record<string, number>[] = []
    for (const [path, picked, name] of [
      ['/explorar', undefined, 'plain'],
      ['/explorar?tipo=anime', /^Anime\s*, incluído$/, 'anime'],
      ['/explorar?destaque=lancamentos', 'Lançamentos', 'lancamentos'],
      ['/explorar?destaque=chegou', 'Chegou', 'chegou'],
      ['/explorar?maior_nota=sim', /^Top 250\s*, incluído$/, 'maior-nota'],
      ['/explorar?avaliar=1', undefined, 'notas'],
      [
        '/explorar?avaliar=1&maior_nota=sim',
        /^Top 250\s*, incluído$/,
        'notas-maior-nota',
      ],
    ] as const) {
      await page.goto(path)
      const rate = page.getByRole('link', {
        name: 'Dar notas',
        exact: true,
      })
      await reactHydrated(orderButton(page))
      const [search, filters, order, mode] = await Promise.all(
        [
          page.getByRole('searchbox').first(),
          page.getByRole('button', { name: /^Filtros/ }),
          orderButton(page),
          rate,
        ].map((each) => each.boundingBox()),
      )
      spots.push({
        top: Math.round(search!.y),
        left: Math.round(search!.x),
        filters: Math.round(filters!.y),
        order: Math.round(order!.y),
        end: Math.round(order!.x + order!.width),
        rate: Math.round(mode!.y),
        rateLeft: Math.round(mode!.x),
      })
      const row = page.locator('[data-chip-row]')
      const chip = await pickedChip(row, picked)
      await expect
        .poll(async () => {
          const [inside, box] = await Promise.all([
            // From 560px the row has no box of its own, and the chips wrap.
            (phone ? row : row.locator('..')).boundingBox(),
            chip.boundingBox(),
          ])
          return (
            box!.x >= inside!.x &&
            box!.x + box!.width <= inside!.x + inside!.width
          )
        })
        .toBe(true)
      if (path === '/explorar?avaliar=1' && phone) {
        for (const n of [0, 1, 2])
          await expect(posters(page).nth(n).getByRole('link')).toBeInViewport({
            ratio: 1,
          })
      }
      await snap(page, info, `cabecalho-${name}`)
    }
    for (const spot of spots) expect(spot).toEqual(spots[0])
  },
)

test(
  'a chip picked half out of sight comes whole into the row',
  { tag: '@layout' },
  async ({ page }) => {
    test.skip(page.viewportSize()!.width >= 560, 'the row wraps there')
    await loginAsBruno(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/explorar')
    const row = page.locator('[data-chip-row]')
    const chip = row.getByRole('link', { name: /^Criterion/ })
    await reactHydrated(chip)
    const inside = (await row.boundingBox())!
    // Half of it past the row's end.
    await row.evaluate((element) => (element.scrollLeft = 0))
    const start = (await chip.boundingBox())!
    await row.evaluate(
      (element, by) => (element.scrollLeft = by),
      start.x + start.width / 2 - (inside.x + inside.width),
    )
    await chip.dispatchEvent('click')
    await expect(chip).toHaveAttribute('aria-current', 'page')
    await expect
      .poll(async () => {
        const box = (await chip.boundingBox())!
        return box.x + box.width <= inside.x + inside.width
      })
      .toBe(true)
  },
)

// Filtros in a Destaque of its own (#2970): the Lançamentos' own filters
// there; in Chegou, which has none, the Galeria's, which leave it.
test(
  'Filtros in Lançamentos filters them, and in Chegou leads to the Galeria',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?destaque=lancamentos')
    await openSheet(page)
    const panel = sheet(page)
    await snap(page, info, 'filtros-lancamentos')
    // Only its own, in the same pattern (#3176).
    await expect(panel.getByRole('heading', { level: 3 })).toHaveText([
      'Tipo',
      'Já vi',
      'Gênero',
      'Nota prevista',
      'Onde assistir',
      'Listas',
    ])
    await panel.getByRole('radio', { name: 'Não vi' }).click()
    await panel.getByRole('button', { name: /^Ver \d+/ }).click()
    await expect(page).toHaveURL(/destaque=lancamentos&visto=nao$/)
    await expect(page.getByRole('button', { name: /^Filtros/ })).toContainText(
      '1',
    )

    await page.goto('/explorar?destaque=chegou')
    await openSheet(page)
    await panel.getByRole('button', { name: 'Drama', exact: true }).click()
    await snap(page, info, 'filtros-chegou')
    await panel.getByRole('button', { name: /^Ver \d+/ }).click()
    await expect(page).toHaveURL(/\/explorar\?genero=Drama$/)
  },
)

test(
  'a phone shows three posters a line, and a chosen size keeps her place and survives a reload',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const phone = page.viewportSize()!.width < 560
    await page.goto('/explorar')
    await reactHydrated(orderButton(page))
    expect(await postersInALine(page)).toBe(phone ? 3 : 5)

    // Down the list with the panel open, the first poster she sees whole.
    const panel = await openOrder(page)
    await snap(page, info, 'ordenar-e-exibir')
    const seen = () =>
      page
        .getByRole('list', { name: 'Títulos' })
        .getByRole('listitem')
        .evaluateAll((items) => {
          const item = items.find(
            (each) => each.getBoundingClientRect().top >= 64,
          )
          return {
            title: item
              ?.querySelector('[data-card-title]')
              ?.getAttribute('data-card-title'),
            top: item?.getBoundingClientRect().top ?? 0,
          }
        })
    await page.mouse.wheel(0, 600)
    let before = await seen()
    await expect
      .poll(async () => {
        const last = before
        const down = await page.evaluate(() => window.scrollY)
        before = await seen()
        return down >= 600 && before.top === last.top
      })
      .toBe(true)
    const size = phone ? '4' : '6'
    await panel
      .getByRole('radio', { name: size })
      .evaluate((radio: HTMLElement) => radio.click())
    await expect.poll(() => postersInALine(page)).toBe(Number(size))
    // It is on the page at the height it had, in its new line.
    const poster = page.locator(`[data-card-title="${before.title}"]`)
    await expect
      .poll(async () => {
        const box = await poster.boundingBox()
        return box && Math.abs(box.y - before.top)
      })
      .toBeLessThan(2)
    await snap(page, info, 'capas-menores')

    await page.reload()
    // Already in the first paint, before React.
    expect(await postersInALine(page)).toBe(Number(size))
    await reactHydrated(orderButton(page))
    expect(await postersInALine(page)).toBe(Number(size))
    if (phone) {
      const card = posters(page).first()
      await expect(card.locator('[data-card-caption]')).toBeHidden()
      // The ⋯ has no caption to stand in: a long press opens the sheet, and
      // the keyboard still finds the ⋯, on the poster.
      const dots = page.getByRole('button', { name: /^Opções: / }).first()
      await expect(dots).toHaveCSS('opacity', '0')
      const sheet = page.getByRole('dialog')
      await page.evaluate(() => window.scrollTo(0, 0))
      await expect(card).toBeInViewport()
      const box = (await card.boundingBox())!
      const at = { x: box.x + box.width / 2, y: box.y + box.height / 3 }
      const touch = await page.context().newCDPSession(page)
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [at],
      })
      await expect(sheet).toBeVisible()
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
      await page.keyboard.press('Escape')
      await expect(sheet).toBeHidden()
      await card.getByRole('link').first().focus()
      await page.keyboard.press('Tab')
      await expect(dots).toBeFocused()
      await expect(dots).toHaveCSS('opacity', '1')
      await snap(page, info, 'opcoes-no-teclado')
    }
    await page.goto('/explorar?avaliar=1')
    expect(await postersInALine(page)).toBe(Number(size))
  },
)

test(
  'a search without catalog suggestions keeps the empty state',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?q=zzzzzzz')
    await expect(
      page.getByText('Nenhum título com esses filtros'),
    ).toBeVisible()
    await snap(page, info, 'empty-search')
  },
)

// #3176: Filtros opens on a line of chips for each main filter, and five rows
// under Mais filtros. One state with the row over the grid: what a tap turns
// on there shows in the row after Ver N títulos, and the row's shows there.
test(
  'Filtros and the row say the same, and two genres and a decade take three taps',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?ordem=ano')
    const filters = sheet(page)
    const row = page.locator('[data-chip-row]')
    const chip = (where: typeof row, name: string) =>
      where.getByRole('button', { name, exact: true })
    const apply = filters.getByRole('button', { name: /^Ver \d+ títulos?$/ })
    const clear = filters.getByRole('button', { name: 'Limpar' })
    await openSheet(page)
    await snap(page, info, 'filtros-nada-ligado')
    await expect(filters.getByRole('heading', { level: 3 })).toHaveText([
      'Tipo',
      'Já vi',
      'Gênero',
      'Clima',
      'Nota do IMDb',
      'Ano',
      'Onde assistir',
      'Mais filtros',
    ])
    await expect(filters.getByRole('listitem')).toHaveText([
      'Prêmios e listas',
      'País e idioma',
      'Pessoas, saga e estúdio',
      'Origem e tags de anime',
      'Tags',
      'Votos e classificação',
    ])
    await expect(clear).toBeDisabled()
    for (const value of ['Drama', 'Comédia', 'anos 2010', '6+'])
      await chip(filters, value).click()
    await filters.getByRole('radio', { name: 'Não vi' }).click()
    await apply.click()
    await expect(filters).toBeHidden()
    await expect(page).toHaveURL(
      /genero=Drama%2CComedy&decada=2010&nota=6&visto=nao&ordem=ano$/,
    )
    await expect(chip(row, 'Gênero · 2')).toBeVisible()
    await expect(chip(row, 'Ano: anos 2010')).toBeVisible()
    await expect(chip(row, 'Nota 6+')).toBeVisible()

    // The other way round: the row's choice, then Limpar.
    await page.goto('/explorar?sem-genero=Drama&visto=nao&ordem=ano')
    await expect(chip(row, 'Gênero: sem Drama')).toBeVisible()
    await openSheet(page)
    const drama = filters.getByRole('button', { name: /^Drama/ })
    await expect(drama).toHaveAttribute('data-state', 'exclude')
    await expect(filters.getByRole('radio', { name: 'Não vi' })).toBeChecked()
    await clear.click()
    await expect(drama).toHaveAttribute('data-state', 'none')
    await apply.click()
    await expect(page).toHaveURL(/\/explorar\?ordem=ano$/)
    // The panel left no entry behind.
    await page.goBack()
    await expect(page).toHaveURL(/sem-genero=Drama&visto=nao&ordem=ano$/)
  },
)

// Spec #2709 D7 (#2717), #3176: the whole screen on the phone and a box from
// 900px, each with the same two levels: the lines, and the page a Ver todos or
// a row opens. Voltar and the browser's Back go up one level, and the foot's
// Ver N títulos applies the draft from either.
test(
  'a page of Filtros goes back to the lines, and applies from there',
  { tag: '@layout' },
  async ({ page, isMobile }, info) => {
    await loginAsBruno(page)
    // Not the bare address, which brings back the last filters.
    await page.goto('/explorar?ordem=ano')
    await openSheet(page)
    const facets = sheet(page)
    const size = page.viewportSize()!
    const box = (await facets.boundingBox())!
    if (isMobile)
      expect(box).toEqual({
        x: 0,
        y: 0,
        width: size.width,
        height: size.height,
      })
    else expect(box.width).toBeLessThan(size.width)

    // The browser's Back pops a level too, and stays on Explorar.
    const lists = await openPage(page, 'Prêmios e listas')
    await page.goBack()
    await expect(facets).toBeVisible()
    await expect(page).toHaveURL(/\/explorar\?ordem=ano$/)

    await openPage(page, 'Prêmios e listas')
    const award = lists.getByRole('button', { name: /^Palma de Ouro/ })
    await award.click()
    await award.click()
    await expect(award).toHaveAttribute('data-state', 'exclude')
    await snap(page, info, 'filtros-premios')
    await lists.getByRole('button', { name: 'Voltar' }).click()
    const opener = facets.getByRole('button', { name: /^Prêmios e listas/ })
    await expect(opener).toHaveAccessibleName(/sem Palma de Ouro/)
    await expect(opener).toBeFocused()
    await facets.getByRole('button', { name: /^Ver \d+ títulos?$/ }).click()
    await expect(facets).toBeHidden()
    await expect(page).toHaveURL(/\/explorar\?sem-premio=Q179808&ordem=ano$/)
    // The levels left no entry behind: one Back is the page before.
    await page.goBack()
    await expect(page).toHaveURL(/\/explorar\?ordem=ano$/)
    await page.goForward()
    await expect(page).toHaveURL(/\/explorar\?sem-premio=Q179808&ordem=ano$/)
  },
)

// The Gênero chip goes straight to its facet on the phone (#2717), and Back
// still shows the facets; Limpar there takes the facet's values out.
test(
  'on the phone the Gênero chip opens its facet, and Back shows the facets',
  { tag: '@layout' },
  async ({ page, isMobile }) => {
    test.skip(!isMobile, 'the desktop keeps the chip menu')
    await loginAsBruno(page)
    await page.goto('/explorar?genero=Drama&ordem=ano')
    const facets = sheet(page, 'Filtros')
    const genre = sheet(page, 'Gênero')
    const drama = genre.getByRole('button', { name: /^Drama/ })
    const chip = page
      .locator('[data-chip-row]')
      .getByRole('button', { name: /^Gênero/ })
    await reactHydrated(chip)
    await chip.click()
    await expect(genre).toBeVisible()
    await genre.getByRole('button', { name: 'Limpar' }).click()
    await expect(drama).toHaveAttribute('data-state', 'none')
    await page.goBack()
    await expect(facets).toBeVisible()
    await facets.getByRole('button', { name: 'Fechar' }).click()
    await expect(facets).toBeHidden()
    await expect(page).toHaveURL(/\/explorar\?genero=Drama&ordem=ano$/)
    await expect(chip).toBeFocused()
  },
)
