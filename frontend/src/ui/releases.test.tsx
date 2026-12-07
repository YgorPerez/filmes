// @vitest-environment jsdom
// The Lançamentos page (#641): Nos cinemas and Chegando by date, the Nota
// prevista, the sort in the address, the Catálogo's films leading to their
// page and the others crediting TMDB; empty, and without TMDB.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vite-plus/test'
import { Releases } from './releases'
import {
  RELEASES_BOTH,
  RELEASES_EMPTY,
  RELEASES_NO_KEY,
} from './releases.fixture'

afterEach(cleanup)

const section = (name: string) => screen.getByRole('region', { name })

// Releases:
it('splits what is in cinemas from what is coming, both oldest first', () => {
  render(<Releases page={RELEASES_BOTH} order="data" />)

  const titles = (name: string) =>
    within(section(name))
      .getAllByRole('listitem')
      .map((li) => li.textContent)
  // In the order of the dates, as Chegando: 12 nov before 19 nov.
  const now = titles('Nos cinemas')
  expect(now).toHaveLength(2)
  expect(now[0]).toContain('Pequenos Milagres')
  expect(now[1]).toContain('Ventania')
  const coming = titles('Chegando')
  expect(coming[0]).toContain('Deserto Branco')
  expect(coming[1]).toContain('Maré Alta')
  // One grid a section, each poster with its date: no weeks.
  expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([])
  expect(within(section('Chegando')).getAllByRole('list')).toHaveLength(1)
  expect(within(section('Chegando')).getByText('10 dez')).toBeTruthy()
})

it('links a Catálogo film to its page, with the Nota prevista', () => {
  render(<Releases page={RELEASES_BOTH} order="data" />)

  const link = screen.getByRole('link', { name: /Pequenos Milagres/ })
  expect(link.getAttribute('href')).toBe('/filme/tt9000601')
  expect(link.textContent).toContain('previsto 8,3')
})

it('credits TMDB for a film outside the Catálogo, with no page link', () => {
  render(<Releases page={RELEASES_BOTH} order="data" />)

  const pages = screen
    .getAllByRole('link')
    .map((a) => a.getAttribute('href'))
    .filter((href) => href?.startsWith('/filme/'))
  expect(pages).toEqual(['/filme/tt9000601', '/filme/tt9000701'])
  expect(
    screen.getByRole('link', { name: 'Ventania no TMDB' }).getAttribute('href'),
  ).toBe('https://www.themoviedb.org/movie/64002')
})

it('by Nota prevista, keeps the order it was given', () => {
  const page = {
    ...RELEASES_BOTH,
    items: RELEASES_BOTH.items.toSorted(
      (a, b) => (b.predicted ?? -1) - (a.predicted ?? -1),
    ),
  }
  render(<Releases page={page} order="nota" />)

  expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([])
  const titles = within(section('Chegando'))
    .getAllByRole('listitem')
    .map((li) => li.textContent)
  expect(titles[0]).toContain('Deserto Branco')
  expect(
    screen
      .getByRole('link', { name: 'Nota prevista' })
      .getAttribute('aria-current'),
  ).toBe('page')
  expect(screen.getByRole('link', { name: 'Data' }).getAttribute('href')).toBe(
    '/lancamentos',
  )
})

it('says when there is nothing, and when TMDB is out', () => {
  render(<Releases page={RELEASES_EMPTY} order="data" />)
  expect(screen.getByText('Nada nos cinemas agora.')).toBeTruthy()
  expect(screen.getByText('Nada estreando nos próximos meses.')).toBeTruthy()
  cleanup()

  render(<Releases page={RELEASES_NO_KEY} order="data" />)
  expect(screen.getByRole('alert').textContent).toContain(
    'Os lançamentos vêm do TMDB',
  )
  expect(screen.queryByRole('region', { name: 'Nos cinemas' })).toBeNull()
})

it('says when the page could not be read', () => {
  render(<Releases page={null} order="data" />)

  expect(screen.getByRole('alert').textContent).toContain(
    'Não deu para ler os lançamentos agora.',
  )
})
