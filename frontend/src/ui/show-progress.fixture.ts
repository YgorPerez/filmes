// Continuar assistindo's data for its stories and tests (#520): Bruno
// halfway through Vila Serena and at the start of O Vale Calado, and done
// with Estação Norte.
import type { ComponentProps } from 'react'
import type { ShowProgress } from './show-progress'

type ShowsView = ComponentProps<typeof ShowProgress>['shows']
type Episode = ShowsView['watching'][number]['episodes'][number]

const ep = (
  episode: string,
  season: number,
  number: number,
  title: string,
): Episode => ({
  episode,
  season,
  number,
  code: `T${season}E${number}`,
  title,
})

const VILA = [
  ep('tt9050711', 1, 1, 'Chegada'),
  ep('tt9050712', 1, 2, 'A Maré Volta'),
  ep('tt9050713', 2, 1, 'Inverno'),
  ep('tt9050714', 2, 2, 'O Farol'),
  ep('tt9050715', 3, 1, 'Despedida'),
]

const VALE = [
  ep('tt9050721', 1, 1, 'Parte Um'),
  ep('tt9050722', 1, 2, 'Parte Dois'),
  ep('tt9050723', 1, 3, 'Parte Três'),
]

/** A cover drawn here, so the stories need no network. */
const COVER =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 2 3'%3E%3Crect width='2' height='3' fill='%23476'/%3E%3C/svg%3E"

export const SHOWS: ShowsView = {
  person: 'bruno',
  watching: [
    {
      show: 'tt9050701',
      title: 'Vila Serena',
      cover: COVER,
      last: VILA[1]!,
      next: VILA[2]!,
      episodes: VILA,
    },
    {
      show: 'tt9050702',
      title: 'O Vale Calado',
      cover: null,
      last: VALE[0]!,
      next: VALE[1]!,
      episodes: VALE,
    },
  ],
  finished: [
    {
      show: 'tt9050703',
      title: 'Estação Norte',
      cover: null,
      last: ep('tt9050733', 2, 1, 'Linha Nova'),
    },
  ],
}

/** The Casa do Bruno's (#526): the same shows, where the Casa stopped. */
export const HOUSEHOLD_SHOWS = {
  household: 'casa-do-bruno',
  watching: SHOWS.watching,
  finished: SHOWS.finished,
}
