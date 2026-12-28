// The sagas of O Farol de Areia (#4535), for the site's stories and the app's:
// a short one, and one of 42 films where it is the 21st.
import farol from '../../frontend/src/ui/fixture-posters/tt9000101.svg?url'
import milagres from '../../frontend/src/ui/fixture-posters/tt9000601.svg?url'
import type { SagaFilm, TitleSaga } from './sagas'

const own = (place: number): SagaFilm => ({
  id: 'tt9000101',
  title: 'O Farol de Areia',
  year: 2012,
  poster: farol,
  imdbRating: 7.6,
  place,
  current: true,
})

export const SHORT_SAGA: TitleSaga = {
  id: 'Q9000301',
  name: 'Trilogia da Maré',
  films: [
    // No poster: the card says its title.
    { id: 'tt9000301', title: 'Cais', year: 2008, seen: 8, place: 1 },
    own(2),
    {
      id: 'tt9000601',
      title: 'Milagres de Domingo',
      year: 2019,
      poster: milagres,
      seen: 'seen',
      place: 3,
    },
  ],
}

const LONG_SAGA: TitleSaga = {
  id: 'Q9000302',
  name: 'Universo das Ilhas do Norte',
  films: Array.from({ length: 42 }, (_, n) =>
    n === 20
      ? own(21)
      : {
          id: `tt90100${String(n + 1).padStart(2, '0')}`,
          title: `Ilha ${n + 1}`,
          year: 1990 + n,
          // Each its own address, so that a story can say which were asked for.
          poster: `${n % 2 ? farol : milagres}#ilha-${n + 1}`,
          ...(n % 3 === 0 && { seen: 9 }),
          place: n + 1,
        },
  ),
}

export const SAGAS_OF_FAROL: readonly TitleSaga[] = [
  SHORT_SAGA,
  {
    id: 'tmdb',
    name: 'O Farol e o Mar - Coleção',
    films: [
      ...SHORT_SAGA.films,
      { id: 'tt9000901', title: 'Maré Baixa', year: 2021, place: 4 },
    ],
  },
  LONG_SAGA,
]
