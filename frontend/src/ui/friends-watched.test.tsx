// @vitest-environment jsdom
// "Amigos que viram" (#600): who she follows that watched the film, each
// with the Nota, the day, a link to the entry on the Perfil and the start
// of the Resenha (folded with a Spoiler); the average with 2 or more Notas;
// and the empty block.
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { FriendsWatched } from './friends-watched'
import { FRIENDS_WATCHED, NO_FRIENDS } from './friends-watched.fixture'

afterEach(cleanup)

describe('FriendsWatched', () => {
  it('lists each friend with her Nota and links her entry on the Perfil', () => {
    render(<FriendsWatched friends={FRIENDS_WATCHED} />)
    const block = screen.getByRole('region', { name: 'Amigos que viram' })
    const items = within(block).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      expect.stringMatching(
        /^Caio viu · 15 nov 2026.*6\/10.*Bonito, mas longo/,
      ),
      expect.stringMatching(/^Beto reviu · 10 nov 2026.*9\/10.*spoiler/),
    ])
    expect(
      within(items[1]!).getByRole('link', { name: 'Beto reviu' }),
    ).toHaveProperty(
      'href',
      expect.stringContaining('/u/beto#diario-2026-11-18-2'),
    )
    expect(within(items[1]!).getByText('O farol apaga no fim.')).toBeTruthy()
    expect(
      within(items[1]!).getByText('O farol apaga no fim.').closest('details'),
    ).not.toBeNull()
    expect(within(block).getByText('Média dos amigos: 7,5 de 10')).toBeTruthy()
  })

  it('says nobody she follows watched it, without an average', () => {
    render(<FriendsWatched friends={NO_FRIENDS} />)
    const block = screen.getByRole('region', { name: 'Amigos que viram' })
    expect(
      within(block).getByText('Ninguém que você segue registrou este filme.'),
    ).toBeTruthy()
    expect(within(block).queryByText(/Média/)).toBeNull()
  })

  it('says nothing about the average with fewer than 2 Notas', () => {
    render(
      <FriendsWatched
        friends={{
          ...FRIENDS_WATCHED,
          average: null,
          friends: [
            {
              ...FRIENDS_WATCHED.friends[0]!,
              entry: { ...FRIENDS_WATCHED.friends[0]!.entry, watched: null },
            },
          ],
        }}
      />,
    )
    expect(screen.queryByText(/Média/)).toBeNull()
    expect(screen.getByRole('listitem').textContent).toMatch(/^Caio viu6\/10/)
  })
})
