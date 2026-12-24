import {
  SAMPLE_COUNTRIES,
  SAMPLE_LANGUAGES,
} from '../ds/filter-samples.fixture'
import type { SessionItem } from '#/platform/session-item'

// The Sessões the sessions' and the guests' screen stories (#2723) show:
// Bruno (the Dono) with Iara, one open from tonight and one told.

const BRUNO = { person: 'bruno', name: 'Bruno', owner: true }
const IARA = { person: 'iara', name: 'Iara', owner: false }

export const OPEN_SESSION: SessionItem = {
  id: '2026-11-20-iara',
  date: '2026-11-20',
  request: 'algo leve pra hoje',
  attendees: [BRUNO, IARA],
  recommendation: [
    { position: 1, id: 'tt0317248', title: 'Cidade de Deus' },
    { position: 2, id: 'tt0140888', title: 'Central do Brasil' },
    { position: 3, id: 'tt14961016', title: 'Ainda Estou Aqui' },
  ],
  open: true,
  chosen: null,
  moods: ['leve'],
  constraints: ['até 2h05'],
  version: 1,
  toTell: false,
  additions: [],
  opener: 'bruno',
}

export const TOLD_SESSION: SessionItem = {
  ...OPEN_SESSION,
  id: '2026-11-14-iara',
  date: '2026-11-14',
  request: 'um clássico brasileiro',
  open: false,
  chosen: { id: 'tt0140888', title: 'Central do Brasil' },
  moods: [],
  constraints: [],
}

export const STALE_SESSION: SessionItem = {
  ...OPEN_SESSION,
  id: '2026-11-17-iara',
  date: '2026-11-17',
  request: 'suspense',
  moods: ['tenso'],
  toTell: true,
}

/** Who a Sessão's form offers: Bruno first, then Iara and Theo, a child. */
export const PEOPLE = [
  BRUNO,
  IARA,
  {
    person: 'theo',
    name: 'Theo',
    owner: false,
    childAge: 9,
    childBirthYear: 2017,
  },
]

export const MOODS = ['leve', 'pra rir', 'tenso', 'pra chorar', 'romântico']

export const POPULAR_TAGS = [
  { name: 'heist', label: 'assalto', films: 42 },
  { name: 'road trip', label: 'viagem de estrada', films: 31 },
  { name: 'time loop', label: 'loop temporal', films: 12 },
]

const named = (...labels: string[]) =>
  labels.map((label) => ({ id: label, label, films: 20 }))

/** The list filters O que assistir? offers. */
export const LISTS = {
  genres: named(
    'Drama',
    'Comédia',
    'Ação',
    'Romance',
    'Suspense',
    'Terror',
    'Crime',
    'Animação',
  ),
  moods: MOODS,
  countries: SAMPLE_COUNTRIES,
  languages: SAMPLE_LANGUAGES,
  services: [
    { id: 8, name: 'Netflix' },
    { id: 119, name: 'Prime Video' },
    { id: 337, name: 'Disney+' },
  ],
  awards: [],
  curatedLists: [],
  tags: POPULAR_TAGS,
}
