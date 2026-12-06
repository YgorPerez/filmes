// Quem já viu? (#543) over the build, on this file's fixture copy: Teo has
// no Notas, so the Session's page asks which of the likely films he has
// seen. On the desktop the Dono marks three for him; on the phone Teo
// marks three himself through the Link da Sessão. Either way the next
// version has none of them. `E2E_SCREENSHOTS=<folder>` saves the grid
// before and the Cartaz after.

import { billboardModel, recommendSession } from '@filmes/engine'
import type { Locator, Page } from '@playwright/test'
import { engineRun, expect, loginAsBruno, snap, test } from './support'

const openWithTeo = () =>
  engineRun((engine) =>
    engine.run(recommendSession({ attendees: ['dono', 'teo'], count: 3 }), {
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
  await grid
    .getByRole('combobox', { name: `Nota para ${label(films[0]!)}` })
    .selectOption('9')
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

const linkFor = async (page: Page, person: string) => {
  await page.getByLabel('Mais ações da Sessão').click()
  const shared = await page
    .getByRole('link', { name: 'Link para os Presentes' })
    .getAttribute('href')
  if (!shared) throw new Error('the Session had no link')
  const href = new URL(shared)
  href.searchParams.set('presente', person)
  return href.href
}

test('the Dono marks three films Teo has seen and the next version has none of them', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'one Session per project')
  const opened = await openWithTeo()
  const session = opened.session.id
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  const grid = page.getByRole('form', { name: 'Filmes que Teo já viu' })
  await expect(grid).toBeVisible()
  await snap(page, info, 'quem-ja-viu-antes')

  await markAndSend(grid, opened.films)

  await expect(page).toHaveURL(
    new RegExp(`/sessoes/${session}\\?feito=vistos$`),
  )
  await expect(
    page.getByText('Já vistos gravados. A lista foi refeita sem eles.'),
  ).toBeVisible()
  await expect(grid).toHaveCount(0)
  await expectGone(
    session,
    opened.films.map((f) => f.id),
  )
  await snap(page, info, 'quem-ja-viu-depois')
})

test('Teo marks three films on the Session link and the next version has none of them', async ({
  page,
  browser,
}, info) => {
  test.skip(info.project.name !== 'mobile', 'one Session per project')
  const opened = await openWithTeo()
  const session = opened.session.id
  await loginAsBruno(page)
  await page.goto(`/sessoes/${session}`)
  const href = await linkFor(page, 'teo')

  const guest = await browser.newContext()
  try {
    const teo = await guest.newPage()
    await teo.goto(href)
    const grid = teo.getByRole('form', { name: 'Filmes que Teo já viu' })
    await expect(grid).toBeVisible()
    await snap(teo, info, 'quem-ja-viu-link-antes')

    await markAndSend(grid, opened.films)

    await expect(teo).toHaveURL(/vistos=feito/u)
    await expect(teo.getByRole('status').first()).toContainText(
      'Já vistos gravados',
    )
    await expect(grid).toHaveCount(0)
    await expectGone(
      session,
      opened.films.map((f) => f.id),
    )
    await snap(teo, info, 'quem-ja-viu-link-depois')
  } finally {
    await guest.close()
  }
})
