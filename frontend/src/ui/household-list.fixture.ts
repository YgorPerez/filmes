// The Lista da Casa of the stories and the tests (#502): two films of the
// fixture's Casa do Bruno, and a search that finds one of them.
import type { SearchAnswer } from '#/platform/catalog-search'
import type { HouseholdListSection } from '#/platform/household-list'
import type { WantedList } from '#/platform/household-list-wanted'

export const LIST_SECTION: HouseholdListSection = {
  films: [
    {
      film: 'tt9005602',
      title: 'Piada Pronta',
      year: 2019,
      addedBy: 'teo',
      addedByName: 'Teo',
      addedOn: '2026-11-20',
    },
    {
      film: 'tt9000301',
      title: 'Jardim Suspenso',
      year: 2017,
      addedBy: 'bruno',
      addedByName: 'Bruno',
      addedOn: '2026-11-02',
    },
  ],
  search: null,
}

const match = (id: string, title: string, year: number) => ({
  id,
  title,
  year,
  votes: 12000,
  rating: 7.4,
  directors: [],
  exact: false,
  brTitle: null,
  originalTitle: null,
})

export const SEARCHED: SearchAnswer = {
  query: 'jardim',
  found: {
    query: 'jardim',
    films: [
      match('tt9000301', 'Jardim Suspenso', 2017),
      match('tt9000302', 'Jardim de Inverno', 2021),
    ],
    people: [],
    genres: [],
    series: [],
    shows: [],
  },
}

export const CASA_LIST: WantedList = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  films: ['tt9000301'],
}

export const VOLEI_LIST: WantedList = {
  household: 'volei',
  name: 'Vôlei de domingo',
  films: [],
}
