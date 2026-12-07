// The Lista da Casa of the stories and the tests (#502): two films of the
// fixture's Casa do Bruno.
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
