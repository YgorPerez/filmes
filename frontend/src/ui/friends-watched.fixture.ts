// "Amigos que viram" (#600) as the engine gives it: two Pessoas she follows,
// one with a Spoiler text and a Revisão, and the average of their Notas.
import type { FriendsWatched } from '@filmes/engine'

export const FRIENDS_WATCHED: FriendsWatched = {
  film: 'tt9000101',
  average: 7.5,
  friends: [
    {
      person: { handle: 'caio', name: 'Caio' },
      entry: {
        id: '2026-11-19-1',
        watched: '2026-11-15',
        rating: 6,
        rewatched: false,
        writeup: 'Bonito, mas longo demais.',
        spoiler: false,
        target: 'diary:2026-11-19-1',
      },
    },
    {
      person: { handle: 'beto', name: 'Beto' },
      entry: {
        id: '2026-11-18-2',
        watched: '2026-11-10',
        rating: 9,
        rewatched: true,
        writeup: 'O farol apaga no fim.',
        spoiler: true,
        target: 'diary:2026-11-18-2',
      },
    },
  ],
}

export const NO_FRIENDS: FriendsWatched = {
  film: 'tt9000101',
  average: null,
  friends: [],
}
