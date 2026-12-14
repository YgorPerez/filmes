// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it } from 'vite-plus/test'
import { YearInReviewScreen } from './year-in-review'
import { FULL_YEAR, SHOWS_ONLY_YEAR } from './year-in-review.fixture'
import { PublicYearInReviewScreen } from './public-year-in-review'
import { PublicStatsScreen } from './public-stats'
import { PUBLIC_FULL, PUBLIC_FULL_YEAR } from './public-stats.fixture'
import { ProgressSlip } from './stats-progress'
import { RankingSlip, StatsTitles } from './stats-ranking'
import { FULL } from './stats.fixture'

afterEach(cleanup)

it('opens a ranking item with its counted films and the Galeria filter', async () => {
  const user = userEvent.setup()
  render(
    <RankingSlip id="genres" title="Gêneros" ranking={FULL.stats.genres} />,
  )
  const row = within(screen.getByText('Drama').closest('li')!)
  await user.click(row.getByText('Drama'))
  expect(row.getByText('Drama').closest('details')?.open).toBe(true)
  expect(
    row
      .getByRole('link', { name: 'O Farol de Areia (2012)' })
      .getAttribute('href'),
  ).toBe('/filme/tt0000001')
  expect(
    row.getByRole('link', { name: 'Ver na Galeria' }).getAttribute('href'),
  ).toBe('/explorar?genero=Drama')
})

it('opens progress with missing titles before seen ones and filters unseen films in Explorar', async () => {
  const user = userEvent.setup()
  render(
    <ProgressSlip
      progress={FULL.stats.progress}
      person="bruno"
      year={null}
      own
    />,
  )
  for (const [label, filter] of [
    ['Criterion Collection', 'curadoria=Q1204187&visto=nao'],
    ['Oscar de melhor filme', 'premio=Q102427&visto=nao'],
    ['Saga da Maré', 'saga=Q2&visto=nao'],
    ['Brasileiros que eu amo', 'lista_id=a1b2c3d4e5&visto=nao'],
    ['As 250 maiores notas do IMDb', 'visto=nao&maior_nota=sim'],
    [/34 filmes na lista agora/, 'visto=nao&lista=sim'],
  ] as const) {
    const summary = screen.getByText(label)
    await user.click(summary)
    expect(summary.closest('details')?.open).toBe(true)
    const row = within(summary.closest('details')!)
    expect(row.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(
      ['/filme/tt0000003', '/filme/tt0000001', `/explorar?${filter}`],
    )
  }
})

it("on someone else's page, the Galeria link keeps the list without her unseen and the watchlist has none", async () => {
  const user = userEvent.setup()
  render(
    <ProgressSlip
      progress={FULL.stats.progress}
      person="bruno"
      year={null}
      own={false}
    />,
  )
  const criterion = screen.getByText('Criterion Collection')
  await user.click(criterion)
  expect(
    within(criterion.closest('details')!)
      .getByRole('link', { name: 'Ver na Galeria' })
      .getAttribute('href'),
  ).toBe('/explorar?curadoria=Q1204187')
  const watchlist = screen.getByText(/34 filmes na lista agora/)
  await user.click(watchlist)
  expect(
    within(watchlist.closest('details')!).queryByRole('link', {
      name: 'Ver na Galeria',
    }),
  ).toBeNull()
})

it('names a film the Catálogo no longer has, never by its tconst', () => {
  render(
    <StatsTitles
      titles={[{ filmId: 'tt9999999', title: null, year: null }]}
      search={null}
    />,
  )
  expect(screen.getByRole('link').textContent).toBe('Um filme fora do Catálogo')
  expect(screen.queryByText(/tt9999999/)).toBeNull()
})

it('opens the decade on a public Perfil and links the crowd and repeat titles', async () => {
  const user = userEvent.setup()
  render(<PublicStatsScreen handle="bruno" page={PUBLIC_FULL} />)
  const decades = within(screen.getByRole('region', { name: 'Décadas' }))
  await user.click(decades.getByRole('button', { name: /2010/ }))
  expect(
    decades
      .getByRole('link', { name: 'O Farol de Areia (2012)' })
      .getAttribute('href'),
  ).toBe('/filme/tt0000001')
  expect(
    decades.getByRole('link', { name: 'Ver na Galeria' }).getAttribute('href'),
  ).toBe('/explorar?decada=2010')
  for (const name of ['Contra o IMDb', 'Filmes mais vistos']) {
    const section = within(screen.getByRole('region', { name }))
    expect(
      section
        .getByRole('link', { name: 'O Farol de Areia (2012)' })
        .getAttribute('href'),
    ).toMatch(/^\/filme\//)
  }
})

it('links every film of the year and opens the most watched people on both pages', async () => {
  const user = userEvent.setup()
  const page = render(
    <YearInReviewScreen
      slug="bruno"
      own={false}
      page={FULL_YEAR}
      year={2025}
    />,
  )
  const links = (name: string) =>
    within(screen.getByRole('region', { name }))
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
  expect(links('O primeiro do ano')).toEqual(['/filme/tt9000601'])
  expect(links('Marcos')).toEqual(['/filme/tt9000101', '/filme/tt9000701'])
  expect(links('As maiores Notas')).toHaveLength(5)
  expect(links('Sessões')).toEqual(['/filme/tt9000601'])
  expect(links('O último do ano')).toEqual(['/filme/tt9000801'])
  const openPerson = async (name: string) => {
    const person = screen.getByText(name)
    await user.click(person)
    const details = person.closest('details')!
    expect(details.open).toBe(true)
    return within(details)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
  }
  expect(await openPerson('Helena Prado')).toEqual([
    '/filme/tt9000101',
    '/explorar?com=Q9000001',
  ])
  page.rerender(
    <PublicYearInReviewScreen
      handle="bruno"
      page={PUBLIC_FULL_YEAR}
      year={2025}
    />,
  )
  expect(await openPerson('Fernanda Montenegro')).toEqual([
    '/filme/tt9000601',
    '/explorar?com=Q9000002',
  ])
  expect(screen.queryByRole('region', { name: 'Sessões' })).toBeNull()
})

it('uses the composer and studio IDs behind their names when switching crew roles', async () => {
  const user = userEvent.setup()
  const ranking = (key: string, label: string) => ({
    mostWatched: [{ ...FULL.stats.crew.directors.mostWatched[0]!, key, label }],
    highestRated: [],
  })
  const crew = {
    ...PUBLIC_FULL.crew,
    composers: ranking('Q321', 'Ana'),
    studios: ranking('Q987', 'Estúdio Azul'),
  }
  render(<PublicStatsScreen handle="bruno" page={{ ...PUBLIC_FULL, crew }} />)
  for (const [role, label, url] of [
    ['Música', 'Ana', '/explorar?compositor=Q321'],
    ['Estúdios', 'Estúdio Azul', '/explorar?estudio=Q987'],
  ] as const) {
    await user.click(screen.getByRole('radio', { name: role }))
    const name = screen.getByText(label)
    await user.click(name)
    const details = within(name.closest('details')!)
    expect(
      details
        .getByRole('link', { name: 'Ver na Galeria' })
        .getAttribute('href'),
    ).toBe(url)
  }
})

it("links the year's Séries de TV to their own page, under /serie", () => {
  render(
    <YearInReviewScreen
      slug="lia"
      own={false}
      page={SHOWS_ONLY_YEAR}
      year={2025}
      kind="shows"
    />,
  )
  const hrefs = within(screen.getByRole('region', { name: 'Séries do ano' }))
    .getAllByRole('link')
    .map((a) => a.getAttribute('href'))
  expect(hrefs.length).toBeGreaterThan(0)
  expect(hrefs.every((href) => href?.startsWith('/serie/'))).toBe(true)
})
