// @vitest-environment jsdom
// The Perfil and Meu gosto's switch: what a visitor reads, and the POST.
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vite-plus/test'
import { ProfileHistory } from './history'
import type { HistoryCard } from '#/platform/history'
import { ProfileScreen, ProfileSwitch } from './profile'

afterEach(cleanup)

const historyCard = (
  id: string,
  film: string,
  title: string,
  fields: Partial<HistoryCard> = {},
): HistoryCard => ({
  id,
  film,
  title,
  originalTitle: null,
  year: 2014,
  kind: 'film',
  day: '2026-11-18',
  recorded: '2026-11-18',
  source: { kind: 'app', name: 'página do filme', session: null },
  rating: null,
  text: null,
  spoiler: false,
  rewatch: false,
  editable: false,
  visibility: 'public',
  target: `seen:ana.${film}`,
  facts: [id],
  poster: null,
  ...fields,
})

const WATCH = historyCard('diario:x', 'tt9000101', 'O Farol de Areia', {
  year: null,
  day: null,
  rating: 7,
  rewatch: true,
  text: 'Um.\n\nDois.',
  target: 'diary:2026-11-20-1',
  editable: false,
})

const PROFILE = {
  handle: 'ana',
  name: 'Ana',
  memberSince: '2026-11-02',
  public: true,
  counts: {
    lists: 1,
    followers: 2,
    following: 3,
    watched: 0,
    history: 1,
  },
  favorites: [],
}

describe('ProfileScreen', () => {
  it('reads her numbers, her Histórico and its paragraphs, with the slots', () => {
    const more = vi.fn<() => void>()
    render(
      <ProfileScreen
        profile={PROFILE}
        history={
          <ProfileHistory
            handle="ana"
            history={{ items: [WATCH], total: 1, more: true }}
            more={{ more, loading: false, failed: false }}
          />
        }
        follow={<button type="button">Seguir</button>}
        lists={<section aria-label="Listas" />}
      />,
    )
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      expect.arrayContaining([
        '1 no Histórico',
        '1 Lista',
        '2 seguidores',
        '3 seguindo',
      ]),
    )
    expect(screen.getByText('não lembra quando')).toBeTruthy()
    expect(screen.getByLabelText('nota 7 de 10').textContent).toBe('7 de 10')
    expect(screen.getByText('revisto')).toBeTruthy()
    expect(screen.getByText('Dois.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Seguir' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Listas' })).toBeTruthy()
    expect(
      screen
        .getAllByRole('link')
        .filter((a) => a.getAttribute('aria-hidden') !== 'true')
        .map((a) => [a.textContent, a.getAttribute('href')]),
    ).toEqual([
      // The Histórico and the Listas jump to their sections.
      ['1 no Histórico', '#historico'],
      ['1 Lista', '#listas'],
      ['2 seguidores', '/u/ana/seguidores'],
      ['3 seguindo', '/u/ana/seguindo'],
      // Her Estatísticas (#627).
      ['EstatísticasFilmes, horas e a Retrospectiva', '/u/ana/estatisticas'],
      // The title opens the watch's page (#602, #1743).
      ['O Farol de Areia', '/u/ana/historico/2026-11-20-1'],
    ])
    // The Histórico grows as it scrolls; the button asks by hand (#895).
    fireEvent.click(screen.getByRole('button', { name: 'Mais do Histórico' }))
    expect(more).toHaveBeenCalled()
  })
})

describe('ProfileSwitch', () => {
  it('posts the opposite of what it shows', () => {
    const { container, rerender } = render(<ProfileSwitch handle="ana" open />)
    const value = () =>
      new FormData(container.querySelector('form')!).get('publico')
    expect(value()).toBe('nao')
    rerender(<ProfileSwitch handle="ana" open={false} notice="aberto" />)
    expect(value()).toBe('sim')
    expect(screen.getByRole('status').textContent).toContain('aberto')
  })
})
