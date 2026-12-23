// Quem já viu? (#543) over the build, on this file's fixture copy: Quim
// has no Notas, so the Link da Sessão asks which of the likely films he
// has seen; he marks three himself, and the next version has none of
// them. The Dono's Cartaz has no grid (#1509): the swipe's Vi e gostei
// and Vi e não gostei say who saw what. `E2E_SCREENSHOTS=<folder>` saves
// the grid before and the link after.

import { billboardModel, recommendSession } from '@filmes/engine'
import type { Locator, Page } from '@playwright/test'
import {
  engineRun,
  expect,
  loginAsBruno,
  sessionLinkOn,
  snap,
  test,
} from './support'

const openWith = (person: string) =>
  engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono', person], count: 3 }), {
      owner: 'bruno',
    }),
  )

const filmsOf = async (session: string) =>
  (await engineRun((engine) => engine.run(billboardModel({ session })))).films

const label = (film: { title: string; year: number | null }) =>
  film.year === null ? film.title : `${film.title} (${film.year})`

/** Marks the films in `grid`, each with a Nota, and sends them. */
async function markAndSend(
  grid: Locator,
  films: ReadonlyArray<{ title: string; year: number | null }>,
) {
  for (const film of films) {
    const box = grid.getByRole('checkbox', { name: label(film), exact: true })
    // A tap before the page hydrates is lost: tap until it holds.
    await expect(async () => {
      if (!(await box.isChecked())) await box.click()
      await expect(box).toBeChecked({ timeout: 1000 })
    }).toPass()
  }
  // The shared Escala de nota, under the grid (#1226): a film counts once
  // it has its Nota (#1542).
  for (const film of films)
    await grid
      .getByRole('group', { name: `Nota para ${label(film)}` })
      .getByRole('radio', { name: '4,5 de 5 estrelas', exact: true })
      .check({ force: true })
  await expect(grid.getByText('3 marcados')).toBeVisible()
  await grid.getByRole('button', { name: 'Pronto' }).click()
}

async function expectGone(session: string, marked: ReadonlyArray<string>) {
  await expect(async () => {
    const now = (await filmsOf(session)).map((f) => f.id)
    expect(now).toHaveLength(3)
    for (const id of marked) expect(now).not.toContain(id)
  }).toPass()
}

/** Opens the folded grid by its line, until the grid shows. */
async function unfold(page: Page, line: RegExp, grid: Locator) {
  await expect(async () => {
    if (!(await grid.isVisible())) await page.getByText(line).click()
    await expect(grid).toBeVisible({ timeout: 1000 })
  }).toPass()
}

const linkFor = async (page: Page, person: string) => {
  const href = new URL(await sessionLinkOn(page))
  href.searchParams.set('presente', person)
  return href.href
}

test('Quim marks three films on the Session link and the next version has none of them', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const opened = await openWith('quim')
  const session = opened.session.id
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  // Not on the Cartaz (#1509): only on her own link.
  await expect(page.getByText('Quem já viu?')).toHaveCount(0)
  const href = await linkFor(page, 'quim')

  const guest = await browser.newContext()
  try {
    const quim = await guest.newPage()
    await quim.goto(href)
    const grid = quim.getByRole('form', { name: 'Filmes que Quim já viu' })
    await unfold(quim, /^Mostrar os \d+ filmes$/u, grid)
    await snap(quim, info, 'quem-ja-viu-link-antes')

    await markAndSend(grid, opened.films)

    await expect(quim).toHaveURL(/vistos=feito/u)
    // The three were on her list, and the line says they left (#1226).
    await expect(quim).toHaveURL(/saiu=3/u)
    await expect(quim.getByRole('status').first()).toContainText(
      '3 filmes saíram: você já viu.',
    )
    await expect(grid).toHaveCount(0)
    await expectGone(
      session,
      opened.films.map((f) => f.id),
    )
    await snap(quim, info, 'quem-ja-viu-link-depois')
  } finally {
    await guest.close()
  }
})
