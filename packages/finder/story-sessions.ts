// The Sessões the screen stories read (#2723): a Casa's access that answers
// from memory, with no server, and the Presentes of one Sessão.
import {
  SAMPLE_COUNTRIES,
  SAMPLE_LANGUAGES,
} from '../../frontend/src/ui/ds/filter-samples.fixture'
import type { SessionListed } from './personal'
import type { AskedRequest, RequestGuide } from './request-guide'
import { MAX_SEEDS, type SeedTile } from './seed-tiles'
import type { SessionAccess } from './session-access'
import type { TellFilm } from './tell'
import type { SessionMember, SessionView } from './session-view'

const done = async () => undefined

const browse = (...labels: string[]) =>
  labels.map((label) => ({ id: label, label }))

const ruler = (name: string, label: string, steps: string[]) => ({
  name,
  label,
  defaultStep: 3,
  steps: steps.map((step) => ({ label: step })),
})

/** What O que assistir? offers in the stories. */
const GUIDE: RequestGuide = {
  lists: {
    genres: browse(
      'Aventura',
      'Comédia',
      'Drama',
      'Suspense',
      'Terror',
      'Animação',
      'Documentário',
      'Romance',
      'Ficção científica',
    ),
    moods: ['leve', 'pra rir', 'tenso', 'pra chorar', 'romântico'],
    countries: SAMPLE_COUNTRIES,
    languages: SAMPLE_LANGUAGES,
    services: [
      { id: 8, name: 'Netflix' },
      { id: 119, name: 'Prime Video' },
      { id: 337, name: 'Disney+' },
      { id: 307, name: 'Globoplay' },
      { id: 11, name: 'Mubi' },
    ],
    awards: browse('Oscar de Melhor Filme', 'Palma de Ouro'),
    curatedLists: browse('Melhores do cinema brasileiro'),
    tags: [
      { name: 'praia', label: 'Praia' },
      { name: 'heist', label: 'Assalto' },
    ],
  },
  moods: ['leve', 'pra rir', 'tenso', 'pra chorar', 'romântico'],
  sliders: [
    ruler('ritmo', 'Ritmo', [
      'Bem lento',
      'Lento',
      'Tanto faz',
      'Ágil',
      'Sem respiro',
    ]),
    ruler('fama', 'Fama', [
      'Escondido',
      'Pouco visto',
      'Tanto faz',
      'Conhecido',
      'Todo mundo viu',
    ]),
  ],
}

/** The current request of the Sessão in the stories, for Editar o pedido. */
const ASKED: AskedRequest = {
  version: 1,
  fields: {
    climas: ['leve'],
    'sem-climas': ['tenso'],
    duracao: ['155'],
    'sem-lento': ['sim'],
    servico: ['8'],
    com: ['Q36970'],
  },
  labels: { Q36970: 'Fernanda Montenegro' },
  words: 'algo leve pra hoje',
}

/** The tiles of Parecido com, no one's Nota on them. */
const SEEDS: SeedTile[] = [
  ['Central do Brasil', 1998],
  ['O Farol de Areia', 2012],
  ['Fronteira', 2008],
  ['Ponte Aérea', 2016],
  ['Maré Baixa', 2003],
  ['A Casa de Vidro', 2019],
  ['Noite Curta', 2021],
].map(([title, year], i) => ({
  id: `tt900010${i}`,
  title: String(title),
  year: Number(year),
  poster: null,
  newToThem: i === 2,
}))

/** The one more like a pick. */
const LIKE: SeedTile = {
  id: 'tt9000200',
  title: 'Estrada de Terra',
  year: 2005,
  poster: null,
  newToThem: true,
}

const tellFilm = ({
  id,
  title,
  secondTitle,
  year,
  poster,
}: TellFilm): TellFilm => ({
  id,
  title,
  ...(secondTitle && { secondTitle }),
  ...(year && { year }),
  ...(poster && { poster }),
})

export const MEMBERS: SessionMember[] = [
  { person: 'iara', name: 'Iara', initial: 'I', color: 1, voted: true },
  { person: 'teo', name: 'Teo', initial: 'T', color: 2, voted: false },
  { person: 'ana', name: 'Ana', initial: 'A', color: 3, voted: false },
]

/** The Casa voting as Ana, with `listed` on Sessões and `view` for any
 * Sessão she opens; a revision she already has reads as null. */
export function storySessions({
  listed = [],
  view,
  refused,
}: {
  listed?: SessionListed[]
  view?: SessionView
  /** O que assistir? or Editar o pedido is refused with this code. */
  refused?: string
}): SessionAccess {
  return {
    personal: false,
    form: async () => ({
      films: (view?.cards ?? []).map(tellFilm),
      earlier: [],
      ...(view?.tonight?.confirmed && {
        film: tellFilm(
          view.cards.find((card) => card.id === view.tonight?.film) ?? {
            id: view.tonight.film,
            title: view.tonight.title,
          },
        ),
      }),
      people: MEMBERS.map(({ person, name }) => ({ person, name })),
    }),
    tell: done,
    sessions: async () => listed,
    read: async (_id, revision) =>
      view && revision !== view.revision ? view : null,
    edit: async () => {
      if (refused) throw new Error(refused)
    },
    asked: async () => ASKED,
    vote: done,
    confirmTonight: done,
    guide: async () => GUIDE,
    seeds: async ({ film }) => ({
      tiles: film ? [LIKE] : SEEDS,
      maxPicks: MAX_SEEDS,
    }),
    lookup: async (_person, field) =>
      field === 'com'
        ? [{ value: 'Q36970', label: 'Fernanda Montenegro' }]
        : [],
    search: async () => [
      { id: 'tt0317248', title: 'Cidade de Deus', year: 2002 },
    ],
    again: async () => 'sessao-nova',
    ask: async () => {
      if (refused) throw new Error(refused)
      return 'sessao-nova'
    },
  }
}
