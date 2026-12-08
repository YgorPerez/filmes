// The home's Prateleiras (#654), over the build and the fixture copy:
// Bruno, given 9 Notas more to reach the 20 of `[rating_percentile]
// min_ratings`, sees "Para você" under the counter, and a tap lands on the
// film's page; Vera, with one Nota, sees no shelf, and why. Writes Bruno's 9 Notas,
// the same on a retry and in the other project.
// `E2E_SCREENSHOTS=<folder>` saves a capture of each screen.

import { personRate } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAs,
  loginAsBruno,
  snap,
  tab,
  test,
} from './support'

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

test('a tapped tab is marked at once, before its page arrives', async ({
  page,
}) => {
  // #1110: right after the tap, Explorar showed with Hoje still lit, and
  // was right ~100 ms later. The bar is read on the frame right after the
  // tap, and again once it has settled: the tapped tab is already marked,
  // in its final colours, and the one left already let go.
  await loginAsBruno(page)
  // Before the page hydrates, a tap loads Explorar whole: wait for React on
  // the tab, and for the browser to be idle after it.
  await page.waitForFunction(() => {
    const link = document.querySelector('nav a[data-tab="explore"]')
    return (
      link !== null && Object.keys(link).some((k) => k.startsWith('__react'))
    )
  })
  await page.evaluate(
    () => new Promise((done) => requestIdleCallback(() => done(null))),
  )
  const loads: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'document') loads.push(r.url())
  })
  const { first, settled } = await page.evaluate(async () => {
    const bar = () =>
      [...document.querySelectorAll<HTMLElement>('nav a[data-tab]')].map(
        (a) => {
          const style = getComputedStyle(a)
          return {
            tab: a.dataset.tab,
            current: a.getAttribute('aria-current'),
            color: style.color,
            background: style.backgroundColor,
          }
        },
      )
    document.querySelector<HTMLElement>('nav a[data-tab="explore"]')?.click()
    await new Promise((done) => requestAnimationFrame(done))
    const first = bar()
    await new Promise((done) => setTimeout(done, 600))
    return { first, settled: bar() }
  })
  expect(first.filter((t) => t.current === 'page').map((t) => t.tab)).toEqual([
    'explore',
  ])
  expect(first).toEqual(settled)
  await expect(page).toHaveURL(/\/explorar$/)
  await expect(tab(page, 'Explorar')).toHaveAttribute('aria-current', 'page')
  // The router took the tap: no page was loaded whole.
  expect(loads).toEqual([])
})
