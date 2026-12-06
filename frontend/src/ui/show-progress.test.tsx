// @vitest-environment happy-dom
// Continuar assistindo (#520): the next episode of each show, "Vi" and the
// sheet posting the episode to mark, the finished shows on her page, and
// what the last form did with its undo.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { ShowProgress } from './show-progress'
import { SHOW_PROGRESS } from './show-progress.copy'
import { SHOWS } from './show-progress.fixture'

afterEach(cleanup)

const fieldsOf = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form))

describe('ShowProgress', () => {
  it('gives each show its next episode, and Vi posts it for the home', () => {
    render(<ShowProgress shows={SHOWS} where="inicio" />)
    const rows = within(
      screen.getByRole('region', { name: SHOW_PROGRESS.title }),
    ).getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    const vila = within(rows[0]!)
    expect(vila.getByText('T2E1 a seguir')).toBeTruthy()
    expect(vila.getByText('Inverno')).toBeTruthy()
    const seen = vila.getByRole('button', { name: 'Vi T2E1 de Vila Serena' })
    expect(fieldsOf(seen.closest('form')!)).toEqual({
      pessoa: 'bruno',
      serie: 'tt9050701',
      voltar: 'inicio',
      ate: 'tt9050713',
      agora: 'sim',
    })
    // The home lists no finished show.
    expect(screen.queryByText(SHOW_PROGRESS.finished)).toBeNull()
  })

  it('links each show, in progress or finished, to its page (#529)', () => {
    render(<ShowProgress shows={SHOWS} where="pessoa" finished />)
    expect(
      screen.getByRole('link', { name: 'Vila Serena' }).getAttribute('href'),
    ).toBe('/serie/tt9050701')
    const finished = screen.getByRole('list', { name: SHOW_PROGRESS.finished })
    expect(within(finished).getAllByRole('link')).toHaveLength(
      SHOWS.finished.length,
    )
  })

  it('opens the sheet on the next episode, by season', () => {
    render(<ShowProgress shows={SHOWS} where="pessoa" />)
    const sheet = screen.getByRole('form', {
      name: SHOW_PROGRESS.sheetLabel('Vila Serena'),
    })
    const pick = within(sheet).getByLabelText(SHOW_PROGRESS.pick)
    expect((pick as HTMLSelectElement).value).toBe('tt9050713')
    expect(
      within(sheet)
        .getAllByRole('group')
        .map((g) => g.getAttribute('label')),
    ).toEqual(['Temporada 1', 'Temporada 2', 'Temporada 3'])
    expect(fieldsOf(sheet as HTMLFormElement)).toMatchObject({
      voltar: 'pessoa',
      ate: 'tt9050713',
    })
  })

  it('lists the finished shows on her page', () => {
    render(<ShowProgress shows={SHOWS} where="pessoa" finished />)
    const done = screen.getByRole('list', { name: SHOW_PROGRESS.finished })
    expect(within(done).getByText('Estação Norte')).toBeTruthy()
    expect(within(done).getByText('Terminou em T2E1')).toBeTruthy()
  })

  it('says what a marking did, and its undo takes out the episodes it marked', () => {
    render(
      <ShowProgress
        shows={SHOWS}
        where="inicio"
        done={{
          kind: 'marked',
          show: 'tt9050701',
          episodes: ['tt9050711', 'tt9050712'],
        }}
      />,
    )
    const status = screen.getByRole('status')
    expect(
      within(status).getByText('Vila Serena: 2 episódios marcados.'),
    ).toBeTruthy()
    const undo = within(status).getByRole('button', {
      name: SHOW_PROGRESS.undoLabel('Vila Serena'),
    })
    const form = new FormData(undo.closest('form')!)
    expect(form.get('acao')).toBe('desfazer')
    expect(form.getAll('episodio')).toEqual(['tt9050711', 'tt9050712'])
  })

  it('says a refusal, and an undo with no undo of its own', () => {
    const { rerender } = render(
      <ShowProgress
        shows={SHOWS}
        where="inicio"
        done={{ kind: 'refused', show: 'tt9050702' }}
      />,
    )
    expect(screen.getByRole('alert').textContent).toContain(
      SHOW_PROGRESS.refused('O Vale Calado'),
    )
    rerender(
      <ShowProgress
        shows={SHOWS}
        where="inicio"
        done={{ kind: 'undone', show: 'tt9999999' }}
      />,
    )
    expect(screen.getByRole('status').textContent).toBe(
      SHOW_PROGRESS.undone(SHOW_PROGRESS.someShow),
    )
  })

  it('shows nothing with no show in progress', () => {
    const { container } = render(
      <ShowProgress shows={{ ...SHOWS, watching: [] }} where="inicio" />,
    )
    expect(container.innerHTML).toBe('')
  })
})
