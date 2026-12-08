// The home's Prateleiras (#654), over the build and the fixture copy:
// Bruno, given 9 Notas more to reach the 20 of `[rating_percentile]
// min_ratings`, sees "Para você" under the counter, and a tap lands on the
// film's page; Vera, with one Nota, sees no shelf, and why. Writes Bruno's 9 Notas,
// the same on a retry and in the other project.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { personRate } from '@filmes/engine'
import { engineRun, expect, loginAs, loginAsBruno, snap, test } from './support'

/** Films Bruno had not rated, none of them a neighbour of his Notas. */
const MORE = [
  'tt9005501',
  'tt9005502',
  'tt9005503',
  'tt9005504',
  'tt9005801',
  'tt9005802',
  'tt9005803',
  'tt9028401',
  'tt9028402',
]

test('Para você on the home, and a tap opens the film', async ({
  page,
}, info) => {
  await engineRun((engine) =>
    engine.run(
      personRate({
        person: 'bruno',
        ratings: MORE.map((film) => ({ film, rating: 6 })),
      }),
    ),
  )
  await loginAsBruno(page)

  const forYou = page.getByRole('region', { name: 'Para você' })
  await expect(forYou).toBeVisible()
  await snap(page, info, 'home-shelves')

  const first = forYou.getByRole('link').first()
  const href = await first.getAttribute('href')
  expect(href).toMatch(/^\/filme\/tt\d+$/)
  await first.click()
  await expect(page).toHaveURL(new RegExp(`${href}$`))
})

test('a Dono with few Notas gets no shelf, and reads why', async ({ page }) => {
  // One Nota: before it, the home is the guide alone (#1109).
  await engineRun((engine) =>
    engine.run(
      personRate({
        person: 'vera',
        ratings: [{ film: 'tt9000101', rating: 8 }],
      }),
    ),
  )
  await loginAs(page, 'vera@example.org')

  await expect(
    page.getByRole('heading', { name: 'O que vai ser hoje?' }),
  ).toBeVisible()
  await expect(page.getByText('Separando os filmes…')).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Para você' })).toHaveCount(0)
  // #1042: the place says why, and leads to Dar notas.
  const few = page.getByRole('region', { name: 'Suas Prateleiras' })
  await expect(few).toContainText('aparecem com 20 Notas suas')
  await expect(few.getByRole('link', { name: 'Dar notas' })).toHaveAttribute(
    'href',
    '/meu-gosto/notas',
  )
})

test('the top bar keeps one edge on every tab, wide page or narrow', async ({
  page,
}, info) => {
  // Switching tabs never moves "filmes" or the tabs (#973).
  test.skip(info.project.name === 'mobile', 'the tabs are at the bottom')
  await page.setViewportSize({ width: 1440, height: 900 })
  await loginAsBruno(page)
  const edges = new Set<string>()
  for (const path of [
    '/',
    '/sessoes',
    '/sessoes/nova',
    '/galeria',
    '/filme/tt9000101',
    '/meu-gosto',
  ]) {
    await page.goto(path)
    const bar = page.getByRole('navigation', { name: 'Principal' })
    const brand = await bar.getByText('filmes', { exact: true }).boundingBox()
    const tabs = await bar.getByRole('link').first().boundingBox()
    const footer = await page
      .getByRole('link', { name: 'Créditos das fontes' })
      .boundingBox()
    edges.add(`${brand?.x} ${tabs?.x} ${footer?.x}`)
  }
  expect([...edges]).toHaveLength(1)
})
