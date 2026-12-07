// @vitest-environment happy-dom
// A show's seasons on its title page (#529): the episodes, which ones the
// viewer watched, where she stopped, and the "Marcar até aqui" that posts
// to the marking route and comes back to the page.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import {
  SHOW_PAGE_FINISHED,
  SHOW_PAGE_NO_EPISODES,
  SHOW_PAGE_SAMPLE,
} from './film-page.fixture'
import { ShowSeasons } from './show-seasons'
import { SHOW_SEASONS } from './show-seasons.copy'

afterEach(cleanup)

const formOf = (button: HTMLElement) =>
  Object.fromEntries(new FormData(button.closest('form')!))

describe('ShowSeasons', () => {
  it('lists each season’s episodes with title, year and runtime', () => {
    render(<ShowSeasons page={SHOW_PAGE_SAMPLE} />)

    const first = screen.getByRole('list', { name: 'Temporada 1' })
    const items = within(first).getAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain('T1E1')
    expect(items[0]!.textContent).toContain('Plataforma 1')
    expect(items[0]!.textContent).toContain('2015 · 29min')
    expect(screen.getByRole('list', { name: 'Temporada 2' })).toBeTruthy()
  })

  it('says where she stopped, the next episode, and marks the watched ones', () => {
    render(<ShowSeasons page={SHOW_PAGE_SAMPLE} />)

    expect(
      screen.getByText(SHOW_SEASONS.next('T2E1', 'Linha Nova')),
    ).toBeTruthy()
    expect(screen.getByText(SHOW_SEASONS.stopped('T1E2'))).toBeTruthy()
    expect(screen.getAllByText(SHOW_SEASONS.watched)).toHaveLength(2)
  })

  it('marks up to an episode for the viewer, coming back to this page', () => {
    render(<ShowSeasons page={SHOW_PAGE_SAMPLE} />)

    const button = screen.getByRole('button', {
      name: SHOW_SEASONS.markLabel('T2E1', 'Estação Norte'),
    })
    expect(button.closest('form')!.getAttribute('action')).toBe(
      '/series/marcar',
    )
    expect(formOf(button)).toEqual({
      pessoa: 'vera',
      serie: 'tt9050703',
      ate: 'tt9050733',
      voltar: 'titulo',
    })
    // An episode she already watched has nothing to mark.
    expect(
      screen.queryByRole('button', {
        name: SHOW_SEASONS.markLabel('T1E1', 'Estação Norte'),
      }),
    ).toBeNull()
  })

  it('says a finished show is over', () => {
    render(<ShowSeasons page={SHOW_PAGE_FINISHED} />)

    expect(screen.getByText(SHOW_SEASONS.finished('T2E1'))).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Marcar/u })).toBeNull()
  })

  it('never says a show with no episode in the Catálogo is finished (#1042)', () => {
    render(<ShowSeasons page={SHOW_PAGE_NO_EPISODES} />)

    expect(screen.getByText(SHOW_SEASONS.noEpisodes)).toBeTruthy()
    expect(screen.queryByText(/terminou/u)).toBeNull()
    cleanup()
    // Episodes listed, yet none seen and none next: still not finished.
    render(
      <ShowSeasons
        page={{
          ...SHOW_PAGE_SAMPLE,
          viewer: {
            ...SHOW_PAGE_SAMPLE.viewer!,
            progress: { watched: [], last: null, next: null },
          },
        }}
      />,
    )
    expect(screen.queryByText(/terminou/u)).toBeNull()
  })

  it('without a viewer, lists the episodes with no marking', () => {
    render(<ShowSeasons page={{ ...SHOW_PAGE_SAMPLE, viewer: null }} />)

    expect(screen.getByRole('list', { name: 'Temporada 1' })).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('tells what the last marking did, with its undo', () => {
    render(
      <ShowSeasons
        page={SHOW_PAGE_SAMPLE}
        done={{ kind: 'marked', show: 'tt9050703', episodes: ['tt9050733'] }}
      />,
    )

    expect(screen.getByRole('status').textContent).toContain(
      'Estação Norte: 1 episódio marcado.',
    )
    const undo = screen.getByRole('button', {
      name: 'Desfazer o que marquei em Estação Norte',
    })
    expect(formOf(undo)).toEqual({
      pessoa: 'vera',
      serie: 'tt9050703',
      voltar: 'titulo',
      acao: 'desfazer',
      episodio: 'tt9050733',
    })
  })
})
