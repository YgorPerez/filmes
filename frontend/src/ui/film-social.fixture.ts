// "Em N Listas" and "Nos Favoritos de" (#1174) as the platform gives them:
// two of seven Listas, one of a Pessoa she follows, and three Pessoas with
// the film among their Favoritos, one of them followed.
import type { FilmSocial } from '#/platform/film-page'

export const FILM_SOCIAL_SAMPLE: FilmSocial = {
  lists: {
    film: 'tt9000101',
    title: 'O Farol de Areia',
    kind: 'film',
    page: 1,
    total: 7,
    more: true,
    lists: [
      {
        id: '0a1b2c3d4e',
        title: 'Filmes de mar',
        owner: { handle: 'beto', name: 'Beto' },
        films: 12,
        ranked: true,
        followed: true,
      },
      {
        id: '1a2b3c4d5e',
        title: 'Para ver de novo',
        owner: { handle: 'caio', name: 'Caio' },
        films: 1,
        ranked: false,
        followed: false,
      },
    ],
  },
  favorites: {
    film: 'tt9000101',
    total: 4,
    friends: [{ handle: 'beto', name: 'Beto' }],
    everyone: [
      { handle: 'beto', name: 'Beto' },
      { handle: 'caio', name: 'Caio' },
      { handle: 'dani', name: 'Dani' },
    ],
  },
}

/** Nobody she follows has it, and every Lista fits. */
export const FILM_SOCIAL_STRANGERS: FilmSocial = {
  lists: {
    ...FILM_SOCIAL_SAMPLE.lists,
    total: 1,
    more: false,
    lists: FILM_SOCIAL_SAMPLE.lists.lists.slice(1),
  },
  favorites: {
    film: 'tt9000101',
    total: 1,
    friends: [],
    everyone: [{ handle: 'caio', name: 'Caio' }],
  },
}

export const FILM_SOCIAL_NONE: FilmSocial = {
  lists: { ...FILM_SOCIAL_SAMPLE.lists, total: 0, more: false, lists: [] },
  favorites: { film: 'tt9000101', total: 0, friends: [], everyone: [] },
}
