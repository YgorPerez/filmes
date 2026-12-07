// The Casas of the stories and the tests: the fixture's Casa do Bruno and
// one of Vera's.
import type { StreamingService } from '@filmes/engine'
import type {
  HouseholdEntry,
  HouseholdPage,
  HouseholdPerson,
} from '#/platform/households'
// Made-up logos, as in "Onde assistir", so the stories need no network.
import apple from './fixture-posters/logo-apple.svg?url'
import claro from './fixture-posters/logo-claro.svg?url'
import netflix from './fixture-posters/logo-netflix.svg?url'
import pluto from './fixture-posters/logo-pluto.svg?url'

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

/** TMDB's services of Brazil (#494), the most common first: 12 toggles
 * and the rest by search. */
export const STREAMING_SERVICES: StreamingService[] = [
  { id: 8, name: 'Netflix', logo: netflix, aliases: [] },
  // A logo that does not load, as the fixture's made-up TMDB paths: its
  // initials take its place (#938).
  {
    id: 119,
    name: 'Amazon Prime Video',
    logo: '/logo-que-nao-existe.png',
    aliases: [],
  },
  { id: 337, name: 'Disney+', logo: null, aliases: [] },
  { id: 1899, name: 'Max', logo: null, aliases: [] },
  { id: 307, name: 'Globoplay', logo: null, aliases: [] },
  // Apple TV+ and Apple's store, one service under one name (#938).
  { id: 350, name: 'Apple TV', logo: apple, aliases: [2] },
  { id: 531, name: 'Paramount+', logo: null, aliases: [] },
  { id: 167, name: 'Claro video', logo: claro, aliases: [] },
  { id: 300, name: 'Pluto TV', logo: pluto, aliases: [] },
  { id: 283, name: 'Crunchyroll', logo: null, aliases: [] },
  { id: 11, name: 'MUBI', logo: null, aliases: [] },
  { id: 3, name: 'Google Play Filmes', logo: null, aliases: [] },
  { id: 484, name: 'Claro TV+', logo: claro, aliases: [] },
  { id: 47, name: 'Looke', logo: null, aliases: [] },
  { id: 1771, name: 'Telecine Amazon Channel', logo: null, aliases: [] },
  { id: 227, name: 'Telecine Play', logo: null, aliases: [] },
]

export const HOUSEHOLD: HouseholdPage = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  members: [BRUNO, IARA, TEO],
  createdBy: 'Bruno',
  createdOn: '2026-11-01',
  others: [QUIM, VERA],
  defaults: { moods: ['leve'], noSad: true, maxDuration: 120 },
  services: {
    chosen: [
      STREAMING_SERVICES[0],
      STREAMING_SERVICES[4],
      STREAMING_SERVICES[15],
    ],
    offered: STREAMING_SERVICES,
  },
  history: {
    reviewYears: [2025],
    satisfaction: [
      { person: 'bruno', name: 'Bruno', value: 0.4444, sessions: 2 },
      { person: 'iara', name: 'Iara', value: 1, sessions: 2 },
      { person: 'teo', name: 'Teo', value: 0.75, sessions: 1 },
    ],
    sessions: [
      {
        id: '2026-11-27-bruno-iara-teo',
        date: '2026-11-27',
        open: true,
        film: null,
        reactions: [],
      },
      {
        id: '2026-11-20-bruno-iara-teo',
        date: '2026-11-20',
        open: false,
        film: 'Pequenos Milagres',
        reactions: [
          { name: 'Bruno', rating: 2, report: null },
          { name: 'Iara', rating: 10, report: null },
          { name: 'Teo', rating: null, report: 'neutral' },
        ],
      },
      {
        id: '2026-11-13-bruno-iara',
        date: '2026-11-13',
        open: false,
        film: 'As Horas Lentas',
        reactions: [
          { name: 'Bruno', rating: 8, report: null },
          { name: 'Iara', rating: null, report: 'liked' },
        ],
      },
      {
        id: '2026-11-06-bruno-iara',
        date: '2026-11-06',
        open: false,
        film: null,
        reactions: [{ name: 'Bruno', rating: null, report: 'disliked' }],
      },
    ],
  },
}
