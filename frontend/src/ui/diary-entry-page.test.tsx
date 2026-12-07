// @vitest-environment jsdom
// The page of a Diário entry (#602): whose it is, the notices of a
// private or an Oculto entry, and its Curtidas and comments with the
// Moderação slot and notice, which a private entry has none of.
import type { DiaryEntryJson } from '@filmes/engine'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { DiaryEntryScreen } from './diary-entry-page'
import { PROFILE } from './profile.copy'
import { REACTIONS } from './reactions.copy'
import { REACTIONS_DATA } from './reactions.fixture'

afterEach(cleanup)

const ENTRY: DiaryEntryJson = {
  id: '2026-11-20-1',
  author: 'ana',
  film: 'tt9000101',
  title: 'O Farol de Areia',
  watched: '2026-11-18',
  rating: 9,
  rewatched: false,
  writeup: 'O farol no fim.',
  spoiler: false,
  visibility: 'public',
  created: '2026-11-20',
  factId: 'diario:2026-11-20-1',
}

const AUTHOR = { handle: 'ana', name: 'Ana' }

describe('DiaryEntryScreen', () => {
  it('shows the entry, whose it is, its reactions, the slot and the notice', () => {
    render(
      <DiaryEntryScreen
        author={AUTHOR}
        entry={ENTRY}
        reactions={REACTIONS_DATA}
        notice={<p>aviso da moderação</p>}
        moderation={(said) => <span>moderar {said.name}</span>}
      />,
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'O Farol de Areia' }),
    ).toBeDefined()
    // The way back is her Perfil, at the entry.
    expect(
      screen.getByRole('link', { name: 'Diário de Ana' }).getAttribute('href'),
    ).toBe('/u/ana#diario-2026-11-20-1')
    expect(screen.getByText('O farol no fim.')).toBeDefined()
    expect(screen.getByText('aviso da moderação')).toBeDefined()
    expect(screen.getByText('moderar Beto')).toBeDefined()
  })

  it('opens the film from its title and poster for whoever is logged in, never for a visitor', () => {
    const { rerender } = render(
      <DiaryEntryScreen
        author={AUTHOR}
        entry={ENTRY}
        cover="/poster.jpg"
        linked
        reactions={null}
      />,
    )
    const links = screen
      .getAllByRole('link', { hidden: true })
      .filter((a) => a.getAttribute('href') === '/filme/tt9000101')
    // The title, and the poster beside it.
    expect(links).toHaveLength(2)
    expect(screen.getByRole('link', { name: 'O Farol de Areia' })).toBeDefined()
    rerender(
      <DiaryEntryScreen
        author={AUTHOR}
        entry={ENTRY}
        cover="/poster.jpg"
        reactions={null}
      />,
    )
    expect(screen.queryByRole('link', { name: 'O Farol de Areia' })).toBeNull()
  })

  it('says a private entry is hers alone and an Oculto one why, with no reactions on the private', () => {
    render(
      <DiaryEntryScreen
        author={AUTHOR}
        entry={{
          ...ENTRY,
          visibility: 'private',
          hidden: { on: '2026-11-21', reason: 'Spam' },
        }}
        reactions={null}
      />,
    )
    expect(screen.getByText(PROFILE.entry.private)).toBeDefined()
    expect(screen.getByText(/Spam/)).toBeDefined()
    expect(screen.queryByRole('region', { name: REACTIONS.title })).toBeNull()
  })
})
