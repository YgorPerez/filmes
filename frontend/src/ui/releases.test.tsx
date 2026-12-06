// @vitest-environment jsdom
// The Lançamentos page (#641): Nos cinemas and Chegando by week, the Nota
// prevista, the sort in the address, the Catálogo's films leading to their
// page and the others crediting TMDB; empty, and without TMDB.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { Releases } from './releases'
import {
  RELEASES_BOTH,
  RELEASES_EMPTY,
  RELEASES_NO_KEY,
} from './releases.fixture'

afterEach(cleanup)

const section = (name: string) => screen.getByRole('region', { name })

describe('Releases', () => {
  it('splits what is in cinemas from what is coming, each by week', () => {
    render(<Releases page={RELEASES_BOTH} order="data" />)

    const now = section('Nos cinemas')
    // Newest first: the week of 16 nov before the week of 9 nov.
    expect(
      within(now)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Semana de 16 nov', 'Semana de 9 nov'])
    expect(within(now).getAllByRole('listitem')[0]?.textContent).toContain(
      'Ventania',
    )
    const coming = section('Chegando')
    expect(
      within(coming)
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent),
    ).toEqual(['Semana de 7 dez'])
    expect(within(coming).getByText('10 dez')).toBeTruthy()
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
      screen
        .getByRole('link', { name: 'Ventania no TMDB' })
        .getAttribute('href'),
    ).toBe('https://www.themoviedb.org/movie/64002')
  })

  it('by Nota prevista, keeps the order it was given, without weeks', () => {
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
    expect(
      screen.getByRole('link', { name: 'Data' }).getAttribute('href'),
    ).toBe('/lancamentos')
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
})
