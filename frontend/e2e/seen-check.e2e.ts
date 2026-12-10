// Quem já viu? (#543) over the build, on this file's fixture copy: Teo has
// no Notas, so the Session's page asks which of the likely films he has
// seen. In one test the Dono marks three for him; in the other Quim,
// with no Notas either, marks three himself through the Link da Sessão. Either way the next
// version has none of them. `E2E_SCREENSHOTS=<folder>` saves the grid
// before and the Cartaz after.

import { billboardModel, recommendSession, sagaFilms } from '@filmes/engine'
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

/** Marks the films in `grid`, the first with a Nota, and sends them. */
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
  // The shared Escala de nota, under the grid (#1226).
  await grid
    .getByRole('group', { name: `Nota para ${label(films[0]!)}` })
    .getByRole('radio', { name: 'Nota 9' })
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

test('the Dono marks three films Teo has seen and the next version has none of them', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const opened = await openWith('teo')
  const session = opened.session.id
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  const grid = page.getByRole('form', { name: 'Filmes que Teo já viu' })
  await expect(grid).toBeHidden()
  // One line over the Cartaz (#1036), then Teo's own.
  await page.getByText(/^Você e Teo têm filmes para marcar$/u).click()
  await unfold(page, /^Teo: \d+ filmes para marcar$/u, grid)
  await snap(page, info, 'quem-ja-viu-antes')

  await markAndSend(grid, opened.films)

  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${session}\\?feito=vistos(&saiu=\\d+)?$`),
  )
  // What Pronto removed is said since #1291.
  await expect(page.getByText(/^Já vistos salvos\./u)).toBeVisible()
  await expect(grid).toHaveCount(0)
  await expectGone(
    session,
    opened.films.map((f) => f.id),
  )
  await snap(page, info, 'quem-ja-viu-depois')
})

test('Quim marks three films on the Session link and the next version has none of them', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  // Not Teo: the desktop's marks would leave his grid without these films.
  const opened = await openWith('quim')
  const session = opened.session.id
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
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

test('the Dono marks the Trilogia do Cais for Rosa by its one cover, and she has seen it all (#1491)', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const opened = await openWith('rosa')
  await loginAsBruno(page)
  await page.goto(`/sessoes/${opened.session.id}`)
  const grid = page.getByRole('form', { name: 'Filmes que Rosa já viu' })
  await page.getByText(/^Você e Rosa têm filmes para marcar$/u).click()
  await unfold(page, /^Rosa: \d+ filmes para marcar$/u, grid)
  const cover = grid.getByRole('checkbox', {
    name: 'Saga Trilogia do Cais: 4 filmes',
  })
  await expect(async () => {
    if (!(await cover.isChecked())) await cover.click()
    await expect(grid.getByText(/^Trilogia do Cais: desmarque/u)).toBeVisible({
      timeout: 1000,
    })
  }).toPass()
  await snap(page, info, 'quem-ja-viu-saga')
  await grid.getByRole('button', { name: 'Pronto' }).click()
  await expect(page.getByText(/^Já vistos salvos\./u)).toBeVisible()
  const saga = await engineRun((engine) =>
    engine.run(sagaFilms({ saga: 'Q9016501', person: 'rosa' })),
  )
  expect(saga.films.every((f) => f.seen)).toBe(true)
})
