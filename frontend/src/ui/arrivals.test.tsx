// @vitest-environment jsdom
// The Chegou page (#1176): the rows by day, the Casa named with more than
// one, and the empty page saying what is missing.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { ArrivalsScreen, ArrivalsSkeleton } from './arrivals'
import { ARRIVALS } from './arrivals.copy'
import { ARRIVALS_PAGE, emptyArrivals } from './arrivals.fixture'

afterEach(cleanup)

// ArrivalsScreen:
it('puts each day once over its films, with the service and whose list', () => {
  render(<ArrivalsScreen page={ARRIVALS_PAGE} />)
  expect(
    screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent),
  ).toEqual(['28 de novembro de 2026', '21 de novembro de 2026'])
  expect(
    screen.getByRole('link', { name: 'Sal e Ferrugem' }).getAttribute('href'),
  ).toBe('/filme/tt9000105')
  expect(screen.getByText('Chegou na Netflix')).toBeTruthy()
  expect(screen.getByText('Chegou na Max')).toBeTruthy()
  // A service the list did not name.
  expect(screen.getByText(ARRIVALS.onSome)).toBeTruthy()
  expect(
    screen.getByText('Está na lista de Teo · em Amigos do vôlei'),
  ).toBeTruthy()
  expect(screen.getByText(new RegExp(ARRIVALS.attribution))).toBeTruthy()
})

it('does not name the Casa of a Dono with one', () => {
  render(<ArrivalsScreen page={{ ...ARRIVALS_PAGE, households: 1 }} />)
  expect(screen.getByText('Está na lista da Casa')).toBeTruthy()
  expect(screen.queryByText(/em Casa do Bruno/)).toBeNull()
})

it.each([
  [0, 0, ARRIVALS.empty.noHousehold, '/casas/nova'],
  [2, 0, ARRIVALS.empty.noServices, '/casas'],
  [2, 1, ARRIVALS.empty.nothing, '/galeria'],
] as const)(
  'empty with %i Casas, %i with Serviços, says what fills it',
  (households, withServices, words, href) => {
    render(<ArrivalsScreen page={emptyArrivals(households, withServices)} />)
    expect(screen.getByRole('heading', { name: words.title })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: words.action }).getAttribute('href'),
    ).toBe(href)
  },
)

it('asks for the next page by the button', () => {
  const more = vi.fn<() => void>()
  render(
    <ArrivalsScreen
      page={{ ...ARRIVALS_PAGE, next: 'x' }}
      more={{ more, loading: false, failed: false }}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: ARRIVALS.pages.more }))
  expect(more).toHaveBeenCalled()
  expect(screen.queryByText(new RegExp(ARRIVALS.end))).toBeNull()
})

// ArrivalsSkeleton:
it('says it is loading under the same title', () => {
  render(<ArrivalsSkeleton />)
  expect(screen.getByRole('heading', { name: ARRIVALS.title })).toBeTruthy()
  expect(screen.getByRole('main').getAttribute('aria-busy')).toBe('true')
})
