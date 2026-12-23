// The Sessões the screen stories read (#2723): a Casa's access that answers
// from memory, with no server, and the Presentes of one Sessão.
import type { SessionListed } from './personal'
import type { RequestGuide } from './request-guide'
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

/** What Pedir filme offers in the stories. */
const GUIDE: RequestGuide = {
  lists: {
    genres: browse('Aventura', 'Comédia', 'Drama', 'Suspense', 'Terror'),
    moods: ['leve', 'pra rir', 'tenso', 'pra chorar', 'romântico'],
    countries: browse('Brasil', 'França', 'Japão'),
    languages: browse('português', 'inglês'),
    services: [
      { id: 8, name: 'Netflix' },
      { id: 119, name: 'Prime Video' },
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

const tellFilm = ({ id, title, year, poster }: TellFilm): TellFilm => ({
  id,
  title,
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
  /** Pedir filme is refused with this code. */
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
    edit: done,
    vote: done,
    confirmTonight: done,
    guide: async () => GUIDE,
    lookup: async () => [],
    search: async () => [],
    again: async () => 'sessao-nova',
    ask: async () => {
      if (refused) throw new Error(refused)
      return 'sessao-nova'
    },
  }
}
