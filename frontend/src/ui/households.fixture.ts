// The Casas of the stories and the tests: the fixture's Casa do Bruno and
// one of Vera's.
import type {
  HouseholdEntry,
  HouseholdPage,
  HouseholdPerson,
} from '#/platform/households'

const BRUNO: HouseholdPerson = { person: 'bruno', name: 'Bruno', owner: true }
const IARA: HouseholdPerson = { person: 'iara', name: 'Iara', owner: false }
const TEO: HouseholdPerson = { person: 'teo', name: 'Teo', owner: false }
const QUIM: HouseholdPerson = { person: 'quim', name: 'Quim', owner: false }
const VERA: HouseholdPerson = { person: 'vera', name: 'Vera', owner: true }

export const HOUSEHOLD_LIST: HouseholdEntry[] = [
  {
    household: 'casa-do-bruno',
    name: 'Casa do Bruno',
    members: [BRUNO, IARA, TEO],
  },
  { household: 'volei', name: 'Vôlei de domingo', members: [VERA] },
]

/** The Pessoas a new Casa offers. */
export const PEOPLE: HouseholdPerson[] = [IARA, TEO]

export const HOUSEHOLD: HouseholdPage = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  members: [BRUNO, IARA, TEO],
  createdBy: 'Bruno',
  createdOn: '2026-11-01',
  others: [QUIM, VERA],
  defaults: { moods: ['leve'], noSad: true, maxDuration: 120 },
}
