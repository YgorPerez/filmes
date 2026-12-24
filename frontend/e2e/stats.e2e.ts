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

const behind = (page: Page, name: string) =>
  page.getByRole('list', { name, exact: true }).getByRole('link')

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
      await expect(anonymous.getByText('Maré Baixa')).toHaveCount(0)
      await snap(anonymous, info, 'public')
    } finally {
      await visitor.close()
    }
  },
)
