// @vitest-environment jsdom
// The Calendário's bars open their films (#1724): each bar above 0 is a
// plain link to a `#part` of the page, whose block lists the films behind
// it, all of them, each to its film page.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { PublicStatsScreen } from './public-stats'
import { PUBLIC_FULL } from './public-stats.fixture'
import { CalendarSlip } from './stats-calendar'
import { FULL, YEAR } from './stats.fixture'

afterEach(cleanup)

/** The films the bar named `name` opens: its block's film links. */
const filmsOf = (name: string) => {
  const link = screen.getByRole('link', { name })
  const id = link.getAttribute('href')!.slice(1)
  const block = document.getElementById(id)!
  expect(block.getAttribute('aria-label')).toBe(name)
  return within(block)
    .getAllByRole('link')
    .map((a) => [a.textContent, a.getAttribute('href')])
}

it("a year's months and weekdays above 0 are links to their films", () => {
  render(<CalendarSlip calendar={YEAR.stats.calendar} year={2025} />)
  expect(
    screen
      .getByRole('link', { name: '14 filmes em janeiro de 2025' })
      .getAttribute('href'),
  ).toBe('#calendario-2025-01')
  expect(filmsOf('3 filmes em fevereiro de 2025')).toEqual([
    ['O Farol de Areia (2012)', '/filme/tt0000001'],
    ['Maré Baixa (2015)', '/filme/tt0000002'],
    ['Filme 3 (2002)', '/filme/tt0100002'],
    ['Fechar', '#calendario'],
  ])
  // A busy month opens all its films, past [stats] max_films (10).
  const january = filmsOf('14 filmes em janeiro de 2025')
  expect(january).toHaveLength(15)
  expect(january.at(-2)).toEqual(['Filme 14 (2013)', '/filme/tt0100013'])
  expect(filmsOf('1 filme às quintas')[0]).toEqual([
    'O Farol de Areia (2012)',
    '/filme/tt0000001',
  ])
  // March had no film: its bar is no link, and it has no block.
  expect(screen.queryByRole('link', { name: /março/ })).toBeNull()
  expect(document.getElementById('calendario-2025-03')).toBeNull()
})

it('all time, each year is a link to its films', () => {
  render(<CalendarSlip calendar={FULL.stats.calendar} year={null} />)
  expect(filmsOf('15 filmes em 2024')[0]).toEqual([
    'O Farol de Areia (2012)',
    '/filme/tt0000001',
  ])
  expect(
    screen
      .getByRole('link', { name: '17 filmes em 2025' })
      .getAttribute('href'),
  ).toBe('#calendario-2025')
  expect(
    screen.getByRole('link', { name: '9 filmes aos sábados' }),
  ).toBeTruthy()
})

it('on a public Perfil, the bars open the films the page shows', () => {
  render(<PublicStatsScreen handle="bruno" page={PUBLIC_FULL} />)
  const calendar = within(screen.getByRole('region', { name: 'Calendário' }))
  expect(
    calendar
      .getByRole('link', { name: '17 filmes em 2025' })
      .getAttribute('href'),
  ).toBe('#calendario-2025')
  // Every film of the year, and Fechar.
  expect(filmsOf('17 filmes em 2025')).toHaveLength(18)
})
