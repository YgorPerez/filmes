// Explorar, the Galeria (#556, #1478), over the build and the fixture's
// films, as Bruno: a genre from the chip menus and "Não vi" narrow it and go
// into the address, the grid grows as
// it scrolls and draws only the rows near the screen (#894), and a poster
// opens the film's page. The filters also work without the JavaScript. The rating mode (#569) and the poster's
// Já vi (#562), "Quero ver" (#566) and Indicação (#567) write for Pessoas
// of their own test.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { personView, recommend, recommendSession } from '@filmes/engine'
import { type Locator, type Page } from '@playwright/test'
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

// The home can add two releases to the 122 films (#2459). Read them
// before anyone opens Explorar, whose visitor page is cached for 10 min.
const filmCount = 124
/** Todos, the default (#2713): the films and the 4 Séries de TV. */
const catalogSize = filmCount + 4

test.beforeEach(async ({ request }) => {
  await expect(await request.get('/lancamentos')).toBeOK()
})

const resultCount = (page: Page) =>
  page.locator('p[aria-live=polite]').filter({ hasText: /^[\d.]+$/ })

/** The grid: Títulos under Todos and Anime, Filmes under Filmes and in
 * the rating mode. */
const posters = (page: Page) =>
  page
    .getByRole('list', { name: /^(Títulos|Filmes|Anime)$/ })
    .getByRole('listitem')

/** The plain form of the filters, before the script (#989). */
const filters = (page: Page) => page.getByRole('search', { name: 'Filtros' })

/** The filter sheet (#989): "Filtros" in the rating mode, "Mais filtros"
 * on Explorar (#1478). */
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

/** A chip of Explorar's bar opens its menu, whose choice is a link (#1478):
 * it works before the page hydrates too. */
async function pick(page: Page, menu: string, choice: string) {
  const summary = page
    .locator('details[name="explorar-filtros"] > summary')
    .filter({ hasText: new RegExp(`^${menu}`) })
  const link = page
    .getByRole('list', { name: menu })
    .getByRole('link', { name: choice, exact: true })
  await reactHydrated(summary)
  await expect(async () => {
    if (!(await link.isVisible())) await summary.click()
    await expect(link).toBeVisible({ timeout: 1000 })
  }).toPass()
  await link.click()
}

/** A plain form's way of a value (`Incluir Drama`, a three-way radio,
 * #1294): it is drawn by its label. */
const box = (page: Page, name: string) =>
  filters(page)
    .locator('label')
    .filter({ has: page.getByRole('radio', { name }) })

/** The "Não vi" of a segmented control: its radio is hidden under the
 * label, which takes the tap. */
const notSeen = (scope: Locator) =>
  scope.locator('label').filter({ hasText: /^Não vi$/ })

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
    await expect(resultCount(page)).toHaveText(String(catalogSize))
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
    // Já vi is the toggle triplo, right in the row (#1543).
    const unseen = page
      .getByRole('group', { name: 'Já vi' })
      .getByRole('link', { name: 'Não vi', exact: true })
    await reactHydrated(unseen)
    await unseen.click()
    await expect(page).toHaveURL(/[?&]genero=Drama&visto=nao$/)
    await snap(page, info, 'galeria-filtros')
    await expect(
      page.getByRole('button', { name: 'Tirar Drama' }),
    ).toBeVisible()

    await expect(resultCount(page)).not.toHaveText(String(catalogSize))
    await farolIsOut(page)

    await page.goto('/explorar')
    await expect(page).toHaveURL(/genero=Drama&visto=nao$/)
    await unseen.click()
    await expect(page).toHaveURL(/genero=Drama$/)
    await page.getByRole('button', { name: 'Tirar Drama' }).click()
    await expect(page).toHaveURL(/\/explorar$/)
    await expect(resultCount(page)).toHaveText(String(catalogSize))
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
    // links the page itself.
    await posters(page).last().getByRole('link').first().click()
    const film = page.getByRole('dialog')
    await expect(
      film.getByRole('heading', { name: 'Filme', exact: true }),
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
  if (robots.ok())
    expect(await robots.text()).not.toMatch(/^Disallow: *\/(explorar)?\s*$/m)

  await expect(resultCount(page)).toHaveText(String(catalogSize))
  await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(
    0,
  )
  await expect(page.getByRole('link', { name: 'Dar notas' })).toHaveCount(0)
  await expect(page.getByRole('group', { name: 'Já vi' })).toHaveCount(0)
  await expect(page.locator('[aria-label*="Nota prevista"]')).toHaveCount(0)
  await snap(page, info, 'galeria-visitante')

  // The sheet's searches read the Catálogo alone, so they answer her too.
  await openSheet(page, 'Mais filtros')
  const more = sheet(page, 'Mais filtros')
  for (const [field, text, found] of [
    ['Buscar diretor ou ator', 'Helena', 'Helena Prado'],
    ['Buscar tag', 'omanc', 'Romance'],
  ] as const) {
    // The server function answers her (a tag the group already lists
    // shows no new chip, so the answer itself is what is checked).
    const answer = page.waitForResponse(
      (response) =>
        response.url().includes('/_serverFn/') && response.url().includes(text),
    )
    await more.getByRole('searchbox', { name: field }).fill(text)
    const response = await answer
    expect(response.ok()).toBe(true)
    expect(await response.text()).toContain(found)
  }
  await expect(more.getByRole('button', { name: /Helena Prado/ })).toBeVisible()

  // What reads a Pessoa leaves her address, and Dar notas goes to Entrar.
  await page.goto('/explorar?visto=sim&ordem=prevista')
  await expect(page).toHaveURL(/\/explorar$/)
  await page.goto('/explorar?avaliar=1')
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Fexplorar%3Favaliar%3D1$/)
  await page.goto('/explorar')

  await pick(page, 'Gênero', 'Drama')
  await expect(page).toHaveURL(/\/explorar\?genero=Drama$/)
  await expect(resultCount(page)).not.toHaveText(String(catalogSize))
  const seen = posters(page)
    .first()
    .getByRole('link', { name: /^Entre para dizer que já viu / })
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

test('the first arrow key pages Destaques on a narrow desktop', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'mobile', 'a finger scrolls the native list')
  await loginAsBruno(page)
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/explorar')
  const shelves = page.getByRole('navigation', { name: 'Destaques' })
  const links = shelves.getByRole('link')
  await expect(shelves.locator('[data-slot="carousel"]')).toHaveAttribute(
    'data-carousel',
    'on',
  )
  await links.first().focus()
  await page.keyboard.press('ArrowRight')
  await expect(links.first()).not.toBeInViewport()
  await page.keyboard.press('ArrowLeft')
  await expect(links.first()).toBeInViewport()
})

// Drag is an enhancement (#2614): offline, before its chunk is cached, the
// import fails, and the row goes back to the browser's own scroll. The
// worker would answer the chunk before the route could fail it.
test.describe('without the drag engine', () => {
  test.use({ serviceWorkers: 'block' })
  test('Destaques keeps the native scroll when the drag engine cannot load', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'a finger never loads the drag')
    await page.route('**/assets/embla-*.js', (route) => route.abort())
    await loginAsBruno(page)
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto('/explorar')
    const shelves = page.getByRole('navigation', { name: 'Destaques' })
    const carousel = shelves.locator('[data-slot="carousel"]')
    await expect(carousel).toHaveAttribute('data-carousel', 'on')
    await reactHydrated(shelves.getByRole('link').first())
    await shelves.getByRole('link').first().focus()
    await expect(carousel).not.toHaveAttribute('data-carousel', 'on')
    await expect(page.getByText('Esta página não abriu')).toHaveCount(0)
    const list = shelves.getByRole('list')
    await list.evaluate((node) => node.scrollBy(200, 0))
    await expect
      .poll(() => list.evaluate((node) => node.scrollLeft))
      .toBeGreaterThan(0)
  })
})

// The editorial shelves (#658): a link of the row opens the Galeria with
// its filter in the address, and the filters say it. The fixture has two
// films with 25.000 votes and a rating, and none with the Palme d'Or.
test('a shelf opens the filtered Galeria with the filter in the address', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  await page.goto('/explorar?ordem=nota')
  const shelves = page.getByRole('navigation', { name: 'Destaques' })

  await shelves.getByRole('link', { name: 'Os 250 de maior nota' }).click()
  await expect(page).toHaveURL(/\/explorar\?maior_nota=sim&ordem=nota$/)
  await expect(resultCount(page)).toHaveText('2')
  await expect(posters(page).first().getByRole('link')).toHaveAccessibleName(
    /^As Horas Lentas \(2021\), 1h44, IMDb 7,4/,
  )
  await expect(
    shelves.getByRole('link', { name: 'Os 250 de maior nota' }),
  ).toHaveAttribute('aria-current', 'page')
  await snap(page, info, 'galeria-prateleira')
  await shelves.getByRole('link', { name: 'Criterion' }).click()
  await expect(page).toHaveURL(/curadoria=Q1204187&maior_nota=sim&ordem=nota$/)
  await shelves.getByRole('link', { name: 'Criterion' }).click()

  await shelves.getByRole('link', { name: 'Palma de Ouro' }).click()
  await expect(page).toHaveURL(/premio=Q179808&maior_nota=sim&ordem=nota$/)
  await shelves.getByRole('link', { name: 'Os 250 de maior nota' }).click()
  await expect(page).toHaveURL(/premio=Q179808&ordem=nota$/)
  await expect(page.getByText('Nenhum título com esses filtros')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Tirar Palma de Ouro' }),
  ).toBeVisible()
})

// The mode switch (#1803): "Explorar · Dar notas" at the right of the
// title in both, each a link that keeps the search, the filters, the
// Destaques and the order. Dar notas keeps Já vi and Onde assistir,
// and has no "‹ Explorar": the switch is the way out.
test(
  'the mode switch keeps the filters both ways',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const kept =
      'q=ca&genero=Drama&servico=8&sem-servico=337&oferta=aluguel&visto=sim&maior_nota=sim&ordem=nota'
    await page.goto(`/explorar?${kept}`)
    const modes = page.getByRole('navigation', {
      name: 'Explorar ou dar notas',
    })
    await expect(modes.getByRole('link', { name: 'Explorar' })).toHaveAttribute(
      'aria-current',
      'page',
    )

    await modes.getByRole('link', { name: 'Dar notas' }).click()
    await expect(page).toHaveURL(new RegExp(`/explorar\\?avaliar=1&${kept}$`))
    await expect(
      modes.getByRole('link', { name: 'Dar notas' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('a[data-back]')).toHaveCount(0)
    await expect(
      page
        .locator('details[name="explorar-filtros"] > summary')
        .filter({ hasText: 'Onde assistir' }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: 'Tirar Já vi? Sim' }),
    ).toBeVisible()
    await snap(page, info, 'galeria-modo-dar-notas')

    await modes.getByRole('link', { name: 'Explorar' }).click()
    await expect(page).toHaveURL(new RegExp(`/explorar\\?${kept}$`))
    await expect(modes.getByRole('link', { name: 'Explorar' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  },
)

// Dar notas starts at "Já vi? Não" (#1977): a chip she takes away, and
// the address keeps her choice (`todos=1`) through a reload, so the films
// she rated come back, in the grid and in the count.
test('Dar notas starts at Já vi? Não, and taking it away sticks', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/galeria/avaliar?q=farol')
  await expect(page).toHaveURL(/\/explorar\?avaliar=1&q=farol$/)
  const grid = page.getByRole('list', { name: 'Filmes' })
  const farol = grid.getByRole('button', { name: /O Farol de Areia/ })
  const count = page.locator('main p[aria-live="polite"]').first()
  await expect(farol).toHaveCount(0)
  const unseen = Number((await count.innerText()).replace(/\D/g, ''))

  const chip = page.getByRole('button', { name: 'Tirar Já vi? Não' })
  await reactHydrated(chip)
  await chip.click()
  await expect(page).toHaveURL(/[?&]todos=1(&|$)/)
  await expect(page).not.toHaveURL(/[?&]visto=/)
  await expect(farol).toBeVisible()
  await expect
    .poll(async () => Number((await count.innerText()).replace(/\D/g, '')))
    .toBeGreaterThan(unseen)

  await page.reload()
  await expect(page).toHaveURL(/[?&]todos=1(&|$)/)
  await expect(chip).toHaveCount(0)
  await expect(farol).toBeVisible()
})

// A direct visit still defaults to unseen. Switching from Explorar keeps the grid.
test('Dar notas keeps both an unrestricted grid and an explicit Já vi filter', async ({
  page,
}) => {
  await loginAsBruno(page)
  const modes = page.getByRole('navigation', { name: 'Explorar ou dar notas' })
  await page.goto('/explorar?genero=Drama')
  await modes.getByRole('link', { name: 'Dar notas' }).click()
  await expect(page).toHaveURL(/\/explorar\?avaliar=1&genero=Drama&todos=1$/)
  await expect(
    page.getByRole('button', { name: 'Tirar Já vi? Não' }),
  ).toHaveCount(0)
  await expect(page.getByText('Avaliando como Bruno')).toBeVisible()
  await modes.getByRole('link', { name: 'Explorar' }).click()
  await expect(page).toHaveURL(/\/explorar\?genero=Drama$/)
  await expect(
    page.getByRole('button', { name: 'Tirar Já vi? Não' }),
  ).toHaveCount(0)

  await page.goto('/explorar?visto=nao')
  await modes.getByRole('link', { name: 'Dar notas' }).click()
  await expect(page).toHaveURL(/\/explorar\?avaliar=1&visto=nao$/)
  await modes.getByRole('link', { name: 'Explorar' }).click()
  await expect(page).toHaveURL(/\/explorar\?visto=nao$/)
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
  const menu = page.getByRole('list', { name: 'Onde assistir' })
  const hours = page.getByRole('link', { name: 'As Horas Lentas (2021)' })

  await pick(page, 'Onde assistir', 'Netflix')
  await expect(page).toHaveURL(/\/explorar\?servico=8$/)
  await expect(posters(page)).toHaveCount(2)
  await expect(hours).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Guardiões: Hora Final (2026)' }),
  ).toBeVisible()
  await snap(page, info, 'galeria-servicos')
  await pick(page, 'Onde assistir', 'Netflix')
  await expect(page).toHaveURL(/\/explorar$/)
  await expect(menu).toBeHidden()

  // Only for rent on Google Play: out until "Aluguel" counts.
  await pick(page, 'Onde assistir', 'Google Play Filmes')
  await expect(page).toHaveURL(/\/explorar\?servico=3$/)
  await expect(page.getByText('Nenhum título com esses filtros')).toBeVisible()
  await openSheet(page, 'Mais filtros')
  const offers = sheet(page, 'Mais filtros').getByRole('group', {
    name: 'O que conta no serviço',
  })
  await offers.getByRole('button', { name: /^Aluguel/ }).click()
  await snap(page, info, 'galeria-oferta')
  await sheet(page, 'Mais filtros')
    .getByRole('button', { name: /^Ver até \d+ títulos$/ })
    .click()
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
  const buttons = page.getByRole('list', { name: 'Filmes' }).getByRole('button')
  const titles: string[] = []
  // Tapped before the page hydrates, a poster does nothing: tap again.
  for (const [i, key] of ['8', '7', '9', '0', '5'].entries()) {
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
    page.getByText('Mais 15 notas e a gente começa a acertar'),
  ).toBeVisible()

  await page.goto(`/pessoas/${slug}`)
  await section(page, 'Notas').getByText('Ver as Notas, uma a uma').click()
  for (const title of titles)
    await expect(section(page, 'Notas').getByText(title)).toBeVisible()
})

test('the Nota sheet opens film details and returns with its draft', async ({
  page,
}) => {
  const name = ownName('Detalhes')
  const email = `${name.toLowerCase().replace(' ', '.')}@example.org`
  await addOwner(name, email)
  await loginAs(page, email)
  await page.goto('/explorar?ordem=nota')
  await page.getByRole('link', { name: 'Dar notas' }).click()

  const posters = page.getByRole('list', { name: 'Filmes' }).getByRole('button')
  await expect(async () => {
    await posters.nth(0).click()
    await expect(page.getByRole('dialog', { name: /^Nota de / })).toBeVisible({
      timeout: 1000,
    })
  }).toPass()

  await page
    .getByRole('dialog', { name: /^Nota de / })
    .getByRole('button', { name: 'Nota 8' })
    .click()
  await posters.nth(1).click()
  await expect(page.getByRole('dialog', { name: /^Nota de / })).toBeVisible()
  const nota = page.getByRole('dialog', { name: /^Nota de / })
  await nota.getByRole('button', { name: 'Ver detalhes' }).click()

  const details = page.getByRole('dialog').filter({
    has: page.getByRole('link', { name: 'Abrir página' }),
  })
  await expect(details).toBeVisible()
  await details.getByRole('button', { name: 'Fechar' }).click()

  await expect(nota).toBeVisible()
  await nota.getByRole('button', { name: 'Nota 7' }).click()
  await expect(page.getByText('2 notas a gravar')).toBeVisible()
  await page.getByRole('button', { name: 'Pronto' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: '2 notas salvas.' }),
  ).toBeVisible()
  await page.reload()
  for (const [index, value] of [8, 7].entries()) {
    await posters.nth(index).click()
    await expect(nota).toContainText(name)
    await expect(
      nota.getByRole('button', { name: 'Nota ' + value }),
    ).toHaveAttribute('aria-pressed', 'true')
    await nota.getByRole('button', { name: 'Fechar' }).click()
    await expect(posters.nth(index)).toBeFocused()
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
    .getByRole('link', { name: `Avaliar o que ${name} já viu` })
    .first()
  await reactHydrated(rate)
  await rate.click()
  await expect(page).toHaveURL(
    new RegExp(`/explorar\\?avaliar=1&pessoa=${slug}$`),
  )
  const back = page.locator('a[data-back]')
  await expect(back).toHaveText(name)

  // Explorar's bar (#1508): the quick chips and Mais filtros.
  await openSheet(page, 'Mais filtros')
  const more = sheet(page, 'Mais filtros')
  await more.getByLabel('Classificação até').selectOption('12')
  await more.getByLabel('Votos no IMDb').selectOption('10000')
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
  const buttons = page.getByRole('list', { name: 'Filmes' }).getByRole('button')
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
  await strip.getByRole('button', { name: 'Nota 8' }).click()
  await expect(buttons.nth(1)).toHaveAccessibleName(/, Já vi · 8 de 10$/)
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

// The poster's Já vi (#562): a Dono of this test alone (each project has
// its own, as they share the server) rates a film she has not seen 8 from
// the grid. The poster wears the stamp, Meu gosto lists the Nota, and with
// "Não vi" on, the film leaves the grid on reload.
test('a poster’s Já vi writes a Nota of 8 and stamps the poster', async ({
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
  // Before the page hydrates, the poster has no Já vi yet.
  await expect(async () => {
    await poster.getByRole('button', { name: /^Já vi/ }).click()
    await expect(page.getByRole('dialog', { name: /^Nota de / })).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
  await page.getByRole('button', { name: 'Nota 8' }).click()
  // The write is a commit to filmes-dados: slow on a busy machine.
  await expect(
    poster.getByRole('link', { name: /Já vi · 8 de 10/ }),
  ).toBeVisible({
    timeout: 15_000,
  })
  await expect(poster.getByRole('button', { name: 'Desfazer' })).toBeVisible()
  await snap(page, info, 'galeria-ja-vi')
  await page.context().setOffline(true)
  await poster.getByRole('button', { name: 'Desfazer' }).click()
  const pending = page.getByRole('complementary', {
    name: 'Alterações pendentes',
  })
  await expect(pending).toContainText('Desfazer')
  await pending.getByRole('button', { name: 'Descartar' }).click()
  await page.context().setOffline(false)
  await expect(pending).toHaveCount(0)

  await page.reload()
  await expect(page.getByRole('link', { name: label })).toHaveCount(0)

  await page.goto('/meu-gosto')
  await section(page, 'Notas').getByText('Ver as Notas, uma a uma').click()
  const row = section(page, 'Notas').getByRole('listitem').filter({
    hasText: title,
  })
  await expect(row.getByText('nota 8 de 10')).toBeVisible()
})

// Filmes / Séries (#531): a Dono of this test alone switches to the Séries
// de TV, which are the fixture's four, and rates Vila Serena 9 from its
// poster: a Nota of the show, on Meu gosto like a film's.
test('the Séries list the fixture’s shows, and a poster’s Já vi writes a show Nota', async ({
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
  await expect(resultCount(page)).toHaveText('4')
  const shows = page.getByRole('list', { name: 'Séries' }).getByRole('listitem')
  await expect(shows).toHaveCount(4)
  const vila = shows.filter({
    has: page.getByRole('link', { name: 'Vila Serena (2019)' }),
  })
  await expect(vila).toHaveCount(1)
  await snap(page, info, 'galeria-series')

  await expect(async () => {
    await vila.getByRole('button', { name: /^Já vi/ }).click()
    await expect(page.getByRole('dialog', { name: /^Nota de / })).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
  await page.getByRole('button', { name: 'Nota 9' }).click()
  // The write is a commit to filmes-dados: slow on a busy machine.
  await expect(
    vila.getByRole('link', { name: /3 temporadas, IMDb 8,4, Já vi · 9 de 10/ }),
  ).toBeVisible({
    timeout: 15_000,
  })

  await page.goto('/meu-gosto')
  await section(page, 'Notas').getByText('Ver as Notas, uma a uma').click()
  const row = section(page, 'Notas').getByRole('listitem').filter({
    hasText: 'Vila Serena',
  })
  await expect(row.getByText('nota 9')).toBeVisible()
})

// Todos, Filmes, Séries and Anime (#2713): Todos is the default and mixes
// the kinds, each poster opening its own page; Anime is the fixture's
// Japanese animation, a film and a show.
test('Todos mixes films and séries, each poster opens its own page, and Anime picks the anime', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/explorar?votos=50000')
  const kinds = page.getByRole('navigation', { name: 'Tipo de título' })
  await expect(
    kinds.getByRole('link', { name: 'Todos', exact: true }),
  ).toHaveAttribute('aria-current', 'page')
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
  await expect(resultCount(page)).toHaveText('2')
  await expect(
    posters(page).getByRole('link', { name: /^Pequenos Espíritos/ }),
  ).toHaveAttribute('href', '/serie/tt9271302')
  await expect(
    posters(page).getByRole('link', { name: /^Lanterna do Vale/ }),
  ).toHaveAttribute('href', '/filme/tt9271301')
})

// "Quero ver" (#566): a Dono of this test alone puts the first film of the
// grid on her Lista do Finder from the poster's bookmark (#1043); "Na minha
// lista" shows it; taking it off, it leaves that filter.
test('“Quero ver” puts a film on her list and takes it off', async ({
  page,
}, info) => {
  const email = `lia-${info.project.name}@example.org`
  await addOwner(`Lia ${info.project.name}`, email)
  await loginAs(page, email)
  await page.goto('/explorar')

  const poster = posters(page).first()
  const label =
    (await poster.getByRole('link').first().getAttribute('aria-label')) ?? ''
  const toggle = poster.getByRole('button', { name: 'Quero ver' })
  // Before the page hydrates, there is no toggle yet.
  await expect(toggle).toBeVisible()
  await toggle.click()
  // The write is a commit to filmes-dados: slow on a busy machine.
  await expect(toggle).toHaveAttribute('aria-pressed', 'true', {
    timeout: 15_000,
  })
  await expect(poster.getByText('Na minha lista')).toBeVisible()
  await snap(page, info, 'galeria-quero-ver')

  await page.goto('/explorar?lista=sim')
  await expect(posters(page)).toHaveCount(1)
  const listed = posters(page).first()
  await expect(listed.getByRole('link', { name: label })).toBeVisible()
  const off = listed.getByRole('button', { name: 'Quero ver' })
  await expect(off).toBeVisible()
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
  const row = poster.getByRole('button', { name: /^Sessão de / })
  // Before the page hydrates, the menu has no Session rows yet.
  await expect(async () => {
    await poster.locator('summary').click()
    await expect(row).toBeVisible({ timeout: 1000 })
  }).toPass()
  await row.click()
  // The redo is a commit to filmes-dados: slow on a busy machine.
  await expect(notice(page)).toHaveText(/ entrou na Sessão\.$/, {
    timeout: 15_000,
  })
  await snap(page, info, 'galeria-indicar')

  // Her own Indicação names her "você" (#935).
  await page.goto(`/sessoes/${opened.session.id}`)
  await expect(page.getByText('indicado por você')).toBeVisible()
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test(
    'the first 125 kB of HTML include quick filters and a film link',
    { tag: '@layout' },
    async ({ page }, info) => {
      await loginAsBruno(page)
      // One second of uncompressed HTML at 1 Mbps. Hold the rest back
      // to exercise the controls independently of the full filter form.
      await page.route('**/explorar', async (route) => {
        const html = await (await route.fetch()).body()
        await route.fulfill({
          contentType: 'text/html',
          body: html.subarray(0, 125_000),
        })
      })
      await page.goto('/explorar')
      await snap(page, info, 'early')
      await expect(
        page.locator('details[name="explorar-filtros"] > summary').first(),
      ).toBeVisible()
      await expect(
        posters(page).first().locator('a[href^="/filme/"]').first(),
      ).toBeVisible()
      await page
        .locator('details[name="explorar-filtros"] > summary')
        .first()
        .click()
      await expect(
        page.getByRole('link', { name: 'Drama', exact: true }),
      ).toBeVisible()
    },
  )

  test('the filters are a form', async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar')

    await page.getByText('Mais filtros', { exact: true }).click()
    // A group of more than 8 values is a fold of its own (#1294).
    await filters(page).locator('summary', { hasText: 'Gênero' }).click()
    await box(page, 'Incluir Drama').click()
    await notSeen(filters(page)).click()
    await filters(page).getByRole('button', { name: 'Aplicar filtros' }).click()

    // Drama's own field says "só" (#1294); the Galeria reads it as genero.
    await expect(page).toHaveURL(/\/explorar\?.*genero(~|%7E)Drama=so/)
    await expect(page).toHaveURL(/visto=nao/)
    await farolIsOut(page)
  })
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
  await sheet.getByRole('button', { name: 'Nota 8' }).click()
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
    const seen = posters(tab)
      .first()
      .getByRole('button', { name: /^Já vi/ })
    await reactHydrated(seen)
    await expect(async () => {
      await seen.click()
      await expect(tab.getByRole('dialog', { name: /^Nota de / })).toBeVisible({
        timeout: 1000,
      })
    }).toPass()
  }
  await context.setOffline(true)
  await Promise.all([
    page.getByRole('button', { name: 'Nota 8', exact: true }).click(),
    other.getByRole('button', { name: 'Nota 6', exact: true }).click(),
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
  await expect(pending).toContainText(/No servidor · Nota [68]/)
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
    const more = page.getByRole('button', { name: /^Mais filtros/ })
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
      const panel = sheet(page, 'Mais filtros')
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
    await page.goto('/explorar?q=ca&ordem=nota')
    await reactHydrated(
      page.getByRole('searchbox', { name: 'Buscar no Catálogo' }),
    )
    await expect(
      page.getByRole('navigation', { name: 'Destaques' }),
    ).toHaveCount(0)
    await pick(page, 'Gênero', 'Drama')
    await expect(page).toHaveURL(/q=ca&genero=Drama&ordem=nota$/)
    await page.goto('/explorar?genero=Comedy')
    await openSheet(page, 'Mais filtros')
    const more = sheet(page, 'Mais filtros')
    await more.getByRole('button', { name: /^Ver \d+ títulos?$/ }).click()
    await expect(more).toBeHidden()
    await page.goto('/explorar')
    await expect(page).toHaveURL(/explorar\?genero=Drama&ordem=nota$/)
    await page.getByRole('link', { name: 'Séries', exact: true }).click()
    await expect(page).toHaveURL(/explorar\?tipo=serie$/)
    const unseen = page.getByRole('link', { name: 'Não vi', exact: true })
    await unseen.click()
    await expect(page).toHaveURL(/visto=nao/)
    await page.goto('/explorar')
    await expect(page).toHaveURL(/tipo=serie&visto=nao$/)
    await unseen.click()
    await expect(page).toHaveURL(/tipo=serie$/)
    // Filmes has a slot of its own, apart from Todos (#2713).
    await page.getByRole('link', { name: 'Filmes', exact: true }).click()
    await expect(page).toHaveURL(/explorar\?tipo=filme$/)
    await page.getByRole('link', { name: 'Todos', exact: true }).click()
    await expect(page).toHaveURL(/explorar\?genero=Drama&ordem=nota$/)
  },
)

test(
  'the sheet clears a repeated choice and still allows exclusion',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar')
    await openSheet(page, 'Mais filtros')
    const more = sheet(page, 'Mais filtros')
    const award = more.getByRole('button', { name: /^Palma de Ouro/ })
    await award.click()
    await expect(award).toHaveAttribute('data-state', 'include')
    await award.click()
    await expect(award).toHaveAttribute('data-state', 'none')
    await more.getByText('Excluir', { exact: true }).click()
    await award.click()
    await expect(award).toHaveAttribute('data-state', 'exclude')
    await award.click()
    await expect(award).toHaveAttribute('data-state', 'none')
    const age = more.getByLabel('Classificação até')
    await age.selectOption('12')
    await expect(age).toHaveValue('12')
    await age.selectOption({ label: '12 anos', value: '' })
    await expect(age).toHaveValue('')
    const year = more.getByText('Ano passado', { exact: true })
    await year.click()
    await year.click()
    // Every title, and any Lançamento that joined the Catálogo when another
    // spec read the list (#2459).
    await more.getByRole('button', { name: /^Ver \d+ títulos$/ }).click()
    await expect(more).toBeHidden()
    await expect(page).toHaveURL(/\/explorar$/)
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
  await expect(resultCount(page)).toHaveText(String(catalogSize))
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
  await expect(resultCount(page)).toHaveText(String(catalogSize))
  await expect(page).toHaveURL(/\/explorar$/)
})

test(
  'catalog suggestions open a show above filtered films and restore focus on Back',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?decada=2020&q=norte')
    await reactHydrated(page.getByRole('link', { name: 'Séries', exact: true }))
    await snap(page, info, 'catalog-suggestions')
    const row = page.getByRole('region', { name: 'Sugestões do Catálogo' })
    const show = row.getByRole('link', { name: /Estação Norte/ })
    await expect(show).toBeVisible()
    await expect(posters(page)).toHaveCount(1)
    await expect(row.getByText('Nenhum filme encontrado')).toHaveCount(0)
    await show.press('Enter')
    await expect(
      page
        .getByRole('dialog')
        .getByText('Estação Norte', { exact: true })
        .first(),
    ).toBeVisible()
    await page.goBack()
    await expect(show).toBeFocused()
    await expect(page).toHaveURL(/decada=2020/)
  },
)

test(
  'catalog suggestions follow edits and keep the text when switching or clearing gallery filters',
  { tag: '@layout' },
  async ({ page }) => {
    await loginAsBruno(page)
    await page.goto('/explorar?tipo=serie&decada=1990')
    const input = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
    await reactHydrated(input)
    await input.fill('norte')
    const row = page.getByRole('region', { name: 'Sugestões do Catálogo' })
    await expect(row.getByRole('link', { name: /Estação Norte/ })).toBeVisible()
    await row.getByRole('button', { name: 'Limpar filtros' }).click()
    await expect(input).toHaveValue('norte')
    await expect(page).not.toHaveURL(/decada=/)
    await row.getByRole('button', { name: 'Ver em Filmes' }).click()
    await expect(
      row.getByRole('heading', { name: 'Filmes na galeria' }),
    ).toBeVisible()
    await expect(page).not.toHaveURL(/tipo=serie/)
    await expect(input).toHaveValue('norte')
    await input.fill('vi')
    await expect(row.getByRole('link', { name: /Vila Serena/ })).toBeVisible()
    await expect(row.getByRole('link', { name: /Estação Norte/ })).toHaveCount(
      0,
    )
    await page.getByRole('button', { name: 'Limpar a busca' }).click()
    await expect(row).toHaveCount(0)
    await expect(resultCount(page)).toHaveText(String(filmCount))
  },
)

for (const [query, source, destination, kind] of [
  ['estação', 'tipo=filme&', 'tipo=serie&', 'Séries'],
  ['norte', 'tipo=serie&', 'tipo=filme&', 'Filmes'],
] as const)
  test(
    `leading suggestion switches to ${kind} and Back restores the gallery`,
    { tag: '@layout' },
    async ({ page }, info) => {
      await loginAsBruno(page)
      await page.goto('/explorar?' + destination + 'decada=1990&ordem=titulo')
      const unseen = page.getByRole('link', { name: 'Não vi', exact: true })
      await reactHydrated(unseen)
      await unseen.click()
      await expect(page).toHaveURL(/visto=nao/)
      await page.goto('/explorar?' + source + 'ordem=ano&q=' + query)
      const row = page.getByRole('region', { name: 'Sugestões do Catálogo' })
      const shortcut = row.getByRole('button', { name: 'Ver em ' + kind })
      await reactHydrated(shortcut)
      const grid = page
        .getByRole('list', { name: /^(Filmes|Séries)$/ })
        .getByRole('listitem')
      await expect(grid).not.toHaveCount(0)
      const origin = page.url()
      await shortcut.click()
      await expect(
        row.getByRole('heading', { name: kind + ' na galeria' }),
      ).toBeVisible()
      await expect(page).toHaveURL(/decada=1990/)
      await expect(page).toHaveURL(/ordem=titulo/)
      await expect(grid).toHaveCount(0)
      await expect(row.getByText(/Com os filtros atuais/)).toBeVisible()
      await snap(page, info, 'destination-' + query)
      await expect(row.getByRole('button', { name: /Ver em/ })).toHaveCount(0)
      await page.goBack()
      await expect(page).toHaveURL(origin)
      await shortcut.click()
      await expect(
        row.getByRole('heading', { name: kind + ' na galeria' }),
      ).toBeVisible()
      await row.getByRole('button', { name: 'Limpar filtros' }).click()
      await expect(grid).toHaveCount(1)
      await expect(row.getByText(/Com os filtros atuais/)).toHaveCount(0)
      await expect(page.getByRole('searchbox')).toHaveValue(query)
      await expect(page).toHaveURL(/ordem=titulo/)
      await expect(page).not.toHaveURL(/decada=|visto=/)
    },
  )

test(
  'catalog suggestions highlight the series when no film matches',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    await page.goto('/explorar?tipo=filme&decada=2020&q=Estação%20Norte')
    const row = page.getByRole('region', { name: 'Sugestões do Catálogo' })
    const show = row.getByRole('link', { name: /Estação Norte/ })
    const shortcut = row.getByRole('button', { name: 'Ver em Séries' })
    await reactHydrated(shortcut)
    await expect(show).toBeVisible()
    await snap(page, info, 'series-suggestion')
    await expect(
      page.getByRole('link', { name: 'Filmes', exact: true }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(row.getByText('Nenhum filme encontrado')).toBeVisible()
    await expect(page.getByText('0', { exact: true })).toHaveCount(0)
    await expect(page.getByText('Buscar sem os filtros')).toHaveCount(0)
    const origin = page.url()
    await show.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(origin)
    await expect(show).toBeFocused()
    await shortcut.click()
    await expect(page).toHaveURL(/tipo=serie/)
    await expect(page.getByRole('searchbox')).toHaveValue('Estação Norte')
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
