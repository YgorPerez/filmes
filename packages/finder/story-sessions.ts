// The Sessões the screen stories read (#2723): a Casa's access that answers
// from memory, with no server, and the Presentes of one Sessão.
import type { SessionListed } from './personal'
import type { SessionAccess } from './session-access'
import type { TellFilm } from './tell'
import type { SessionMember, SessionView } from './session-view'

const done = async () => undefined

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
}: {
  listed?: SessionListed[]
  view?: SessionView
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
    guide: async () => ({
      lists: {
        genres: [],
        moods: [],
        countries: [],
        languages: [],
        services: [],
        awards: [],
        curatedLists: [],
        tags: [],
      },
      moods: [],
      sliders: [],
    }),
    lookup: async () => [],
    search: async () => [],
    again: async () => 'sessao-nova',
    ask: async () => 'sessao-nova',
  }
}
