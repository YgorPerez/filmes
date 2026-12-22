// The Sessões the screen stories read (#2723): a Casa's access that answers
// from memory, with no server, and the Presentes of one Sessão.
import type { SessionListed } from './personal'
import type { SessionAccess } from './session-access'
import type { SessionMember, SessionView } from './session-view'

const done = async () => undefined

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
  views = {},
}: {
  listed?: SessionListed[]
  view?: SessionView
  /** What each Sessão of `listed` reads as, by its id. */
  views?: Record<string, SessionView>
}): SessionAccess {
  return {
    personal: false,
    response: async () => ({
      name: 'Ana',
      film: view?.tonight?.film ?? '',
      title: view?.tonight?.title ?? '',
      rating: null,
      others: [],
      reports: [],
    }),
    tell: done,
    sessions: async () => listed,
    read: async (id, revision) => {
      const read = views[id] ?? view
      return read && revision !== read.revision ? read : null
    },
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
    ask: async () => 'sessao-nova',
  }
}
