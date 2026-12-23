// The group Estatísticas page (#623) over the build, on the fixture copy:
// a told Session of Bruno, Rosa and Vera, then the page from its ⋯ menu and
// from the Sessões tab. Other tests open Sessions on the same copy, so the
// page is read for this Session's film, not for exact counts.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { recommendSession, recordFeedback } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  openSessionMenu,
  tab,
  snap,
  test,
} from './support'

test('the Dono opens the Estatísticas of a told Session’s group', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one group per project')
  const opened = await engineRun((engine) =>
    engine.run(
      recommendSession({ attendees: ['dono', 'rosa', 'vera'], count: 3 }),
      { owner: 'bruno' },
    ),
  )
  const film = opened.films[0]!
  await engineRun((engine) =>
    engine.run(
      recordFeedback({
        session: opened.session.id,
        film: film.id,
        ratings: ['bruno=4', 'rosa=3'],
      }),
      { owner: 'bruno' },
    ),
  )
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  await openSessionMenu(page)
  await page.getByRole('link', { name: 'Estatísticas deste grupo' }).click()
  await expect(page).toHaveURL(/\/estatisticas\/grupo\?p=bruno,rosa,vera$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Suas estatísticas com Rosa e Vera',
  )
  const chosen = page.getByRole('region', { name: 'Filmes escolhidos' })
  await expect(
    chosen.locator(`a[href="/sessoes/${opened.session.id}"]`),
  ).toHaveText(film.title)
  await expect(
    chosen
      .getByRole('listitem')
      .filter({ has: page.locator(`a[href="/sessoes/${opened.session.id}"]`) }),
  ).toHaveText(/Você 4.*4 de 5 estrelas · Rosa 3.*3 de 5 estrelas/)
  // No pair of the fixture shares enough rated films: a grid of "poucos
  // filmes" says nothing, and the section stays out (#1362).
  await expect(
    page.getByRole('region', { name: 'Compatibilidade' }),
  ).toHaveCount(0)
  // The fixture has no TMDB key: each film's tape is its initial, every
  // one the same 40×60px whatever the letter (#1105).
  const tapes = await chosen
    .locator('.aspect-\\[2\\/3\\]')
    .evaluateAll((boxes) =>
      boxes.map((box) => {
        const { width, height } = box.getBoundingClientRect()
        return `${Math.round(width)}x${Math.round(height)}`
      }),
    )
  expect(tapes.length).toBeGreaterThan(0)
  expect(new Set(tapes)).toEqual(new Set(['40x60']))
  await snap(page, info, 'estatisticas-grupo')

  await tab(page, 'Sessões').click()
  await page.getByRole('link', { name: 'Estatísticas', exact: true }).click()
  await expect(page).toHaveURL(/\/estatisticas\/grupo\?p=bruno$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Suas estatísticas',
  )
  await expect(
    page
      .getByRole('region', { name: 'Filmes escolhidos' })
      .locator(`a[href="/sessoes/${opened.session.id}"]`),
  ).toHaveText(film.title)
  await snap(page, info, 'estatisticas-sessoes')

  await page.goto('/estatisticas/grupo?p=bruno,ninguem')
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText(
    /Estatísticas/,
  )
})
