// What the Estatísticas are for (#3193, spec #3166, D26): a Dona of each
// project chooses a number, a bar and a day, and reads the titles behind
// each; whoever opens her Perfil's does the same, without what is private.

import type { Page } from '@playwright/test'
import {
  addOwner,
  expect,
  loginAs,
  reactHydrated,
  section,
  snap,
  test,
  writeWatch,
} from './support'

const donaOf = (project: string) =>
  project === 'desktop'
    ? { name: 'Estela', slug: 'estela', email: 'estela@example.org' }
    : { name: 'Wanda', slug: 'wanda', email: 'wanda@example.org' }

/** Three films in two months of 2025, one of them an anime and one hers
 * alone. */
const WATCHES = [
  { film: 'tt9000101', watched: '2025-03-02', rating: 9 },
  { film: 'tt9271301', watched: '2025-06-02', rating: 9 },
  { film: 'tt9000102', watched: '2025-06-02', rating: 10, private: true },
]

const choose = async (page: Page, name: string) => {
  const button = page.getByRole('button', { name, exact: true })
  await reactHydrated(button)
  await button.click()
}

/** What the line of each month says of the last of them (#3494), once it
 * is on screen. */
const lastMonth = async (page: Page) => {
  await section(page, 'Mês a mês').scrollIntoViewIfNeeded()
  const line = page.getByRole('slider', { name: 'Mês a mês' })
  return { line, said: await line.getAttribute('aria-valuetext') }
}

const behind = (page: Page, name: string) =>
  page.getByRole('list', { name, exact: true }).getByRole('link')

test(
  'who appears most and her progress, in the whole lists too',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const dona = {
      name: info.project.name === 'desktop' ? 'Olívia' : 'Zilda',
      slug: info.project.name === 'desktop' ? 'olivia' : 'zilda',
      email: `${info.project.name}-listas@example.org`,
    }
    await addOwner(dona.name, dona.email)
    await loginAs(page, dona.email)
    // Two of Helena Prado's, one hers alone, and the first of a trilogy.
    for (const watch of [
      { film: 'tt9000101', watched: '2025-03-02', rating: 9 },
      { film: 'tt9000102', watched: '2025-06-02', rating: 7, private: true },
      { film: 'tt9000401', watched: '2025-06-09', rating: 10 },
    ])
      await writeWatch(dona.slug, watch)

    await page.goto(`/pessoas/${dona.slug}/estatisticas`)
    const helena = 'Helena Prado: 2 títulos, média 4 de 5 estrelas'
    await expect(behind(page, helena)).toHaveCount(2)
    await choose(page, 'Trilogia da Fronteira: 1 de 2')
    await expect(
      behind(page, 'Trilogia da Fronteira: falta 1'),
    ).toHaveAccessibleName(/Fronteira II/)
    await snap(page, info, 'lists')

    // None has three Notas; the genres of the whole list open their own.
    const who = section(page, 'Quem mais aparece')
    await page.getByText('Maior nota', { exact: true }).click()
    await expect(who).toContainText('A maior nota pede 3 títulos')
    await page
      .getByRole('radiogroup', { name: 'Ordem das listas' })
      .getByText('Mais vistos')
      .click()
    await choose(page, 'Ver todos: Diretores')
    const sheet = page.getByRole('dialog')
    await sheet.getByRole('button', { name: helena }).click()
    await expect(
      sheet.getByRole('list', { name: helena }).getByRole('link'),
    ).toHaveCount(2)
    await snap(page, info, 'lists-one', sheet)

    const visitor = await browser.newContext({ viewport: page.viewportSize() })
    try {
      const anonymous = await visitor.newPage()
      await anonymous.goto(`/u/${dona.slug}/estatisticas`)
      await expect(
        behind(anonymous, 'Helena Prado: 1 título, média 4,5 de 5 estrelas'),
      ).toHaveCount(1)
      await expect(anonymous.getByText('Watchlist')).toHaveCount(0)
    } finally {
      await visitor.close()
    }
  },
)

test(
  'the titles behind what she chooses, hers and on her Perfil',
  { tag: '@layout' },
  async ({ page, browser }, info) => {
    const dona = donaOf(info.project.name)
    await addOwner(dona.name, dona.email)
    await loginAs(page, dona.email)
    for (const watch of WATCHES) await writeWatch(dona.slug, watch)

    await page.goto(`/pessoas/${dona.slug}/estatisticas`)
    // It opens on the month with the most, and on her highest Nota.
    await expect(behind(page, 'Junho: 2 títulos')).toHaveCount(2)
    await expect(behind(page, '5 estrelas: 1 título')).toHaveCount(1)
    await snap(page, info, 'stats')
    await choose(page, 'Março: 1 título')
    await expect(behind(page, 'Março: 1 título')).toHaveAccessibleName(
      /O Farol de Areia.*4,5 de 5 estrelas/,
    )
    await choose(page, '3 filmes')
    await expect(behind(page, '3 filmes')).toHaveCount(3)
    const hers = await lastMonth(page)
    expect(hers.said).toBe('Junho de 2025: 2 filmes')
    await hers.line.press('Home')
    await expect(page.getByText('Março de 2025: 1 filme')).toBeVisible()
    await hers.line.press('ArrowRight')
    await expect(page.getByText('Abril de 2025: 0 filmes')).toBeVisible()
    await snap(page, info, 'line', section(page, 'Mês a mês'))

    await page.getByRole('link', { name: '2025', exact: true }).click()
    await section(page, 'Quando você assistiu')
      .getByText('Dias', { exact: true })
      .click()
    await expect(behind(page, '2 de junho: 2 títulos')).toHaveCount(2)
    await page.getByRole('link', { name: 'Anime', exact: true }).click()
    await expect(page).toHaveURL(/ano=2025&tipo=anime/)
    await expect(behind(page, 'Junho: 1 anime')).toHaveAccessibleName(
      /Lanterna do Vale/,
    )

    const visitor = await browser.newContext({ viewport: page.viewportSize() })
    try {
      const anonymous = await visitor.newPage()
      await anonymous.goto(`/u/${dona.slug}/estatisticas`)
      await expect(behind(anonymous, 'Junho: 1 título')).toHaveCount(1)
      await choose(anonymous, '2 filmes')
      await expect(behind(anonymous, '2 filmes')).toHaveCount(2)
      expect((await lastMonth(anonymous)).said).toBe('Junho de 2025: 1 filme')
      await expect(anonymous.getByText('Maré Baixa')).toHaveCount(0)
      await snap(anonymous, info, 'public')
    } finally {
      await visitor.close()
    }
  },
)

test('the year chosen before the kind arrives keeps the kind', async ({
  page,
}) => {
  test.skip(test.info().project.name !== 'desktop', 'one browser is enough')
  const dona = { slug: 'quiteria', email: 'quiteria@example.org' }
  await addOwner('Quitéria', dona.email)
  await loginAs(page, dona.email)
  for (const watch of WATCHES) await writeWatch(dona.slug, watch)
  await page.goto(`/pessoas/${dona.slug}/estatisticas`)
  const link = (name: string) => page.getByRole('link', { name, exact: true })
  await reactHydrated(link('Anime'))

  // The page before stays while its clock stands and the reads wait.
  await page.clock.install()
  await page.clock.pauseAt(Date.now() + 60_000)
  const release = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    await release.promise
    await route.continue()
  })
  await link('Anime').click()
  await expect(page).toHaveURL(/\?tipo=anime$/)
  await link('2025').click()
  release.resolve()

  await expect(page).toHaveURL(/\?ano=2025&tipo=anime$/)
  await page.clock.resume()
  await expect(behind(page, 'Junho: 1 anime')).toHaveCount(1)
})
