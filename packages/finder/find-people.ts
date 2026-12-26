// Adicionar amigos (#3200): the words and the rules the site, the phone and the TV share. What a search and the
// suggestions may show is the engine's (`searchProfiles`, `followSuggestions`, over `canSee`).
import type { ProfileSearchView } from './social-views'
import { plural } from './words.ts'

export const FIND_PEOPLE = {
  add: 'Adicionar',
  title: 'Adicionar amigos',
  label: 'Nome ou endereço do Perfil',
  submit: 'Buscar',
  results: 'Perfis encontrados',
  suggestions: 'Das suas Sessões e Casas',
  none: (query: string) => `Ninguém com Perfil público se chama “${query}”.`,
  failed: 'A busca não abriu.',
  follow: 'Seguir',
  following: 'Seguindo',
  /** What the row's button is called: what it does, and to whom. */
  action: (name: string, following: boolean) =>
    following ? `Seguindo ${name}, deixar de seguir` : `Seguir ${name}`,
  /** All there is of Amigos in a profile without a Conta (#3680). */
  noConta: 'Este perfil não tem Conta. Amigos é só para quem tem.',
  refused: 'Não deu para mudar agora. Tente de novo daqui a pouco.',
} as const

/** While she follows fewer than this, the suggestions show over her Feed. */
const FEW_FOLLOWS = 5
/** The shortest text the engine searches (`PROFILE_SEARCH_MIN`). */
const MIN_LETTERS = 2
/** The longest one. */
export const MAX_LETTERS = 60
/** How long a search waits after the last key. */
const TYPING_MS = 300

type Suggestion = ProfileSearchView['suggestions'][number]

/** Whether the suggestions show over the Feed. */
export const suggests = ({ suggestions, follows }: ProfileSearchView) =>
  suggestions.length > 0 && (follows ?? FEW_FOLLOWS) < FEW_FOLLOWS

/** Why someone is suggested: the Sessões they were in together, their Casa. */
export const sharedWith = ({ sessions, household }: Suggestion) =>
  [
    sessions && `${plural(sessions, 'Sessão', 'Sessões')} juntos`,
    household && 'da sua Casa',
  ]
    .filter(Boolean)
    .join(' · ')

/** What `text` searches; '' for the suggestions. */
export const searched = (text: string) => {
  const name = text.trim()
  return name.length < MIN_LETTERS ? '' : name
}

/** Asks for what she types once she stops; `now` does not wait. */
export function typing(look: (query: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const stop = () => clearTimeout(timer)
  return {
    type(text: string) {
      stop()
      timer = setTimeout(() => look(searched(text)), TYPING_MS)
    },
    now(text: string) {
      stop()
      look(searched(text))
    },
    stop,
  }
}

/** `view` once she follows the Perfil at `handle` (`on`), or stops. */
export function followed(
  view: ProfileSearchView,
  handle: string,
  on: boolean,
): ProfileSearchView {
  let changed = false
  const mark = <T extends { handle: string; following?: boolean }>(
    people: readonly T[],
  ) =>
    people.map((person) => {
      if (person.handle !== handle || !!person.following === on) return person
      changed = true
      return { ...person, following: on }
    })
  const next = {
    ...view,
    results: mark(view.results),
    suggestions: mark(view.suggestions),
  }
  if (!changed) return view
  const { follows } = view
  return {
    ...next,
    ...(typeof follows === 'number' && { follows: follows + (on ? 1 : -1) }),
  }
}

type Found = {
  /** The last answer; none before the first. */
  view: ProfileSearchView | null
  status: 'busy' | 'idle' | 'failed'
}

/** The app's searches, one after the other: only the last one's answer shows. */
export function peopleFinder(
  read: (query: string) => Promise<ProfileSearchView>,
) {
  let state: Found = { view: null, status: 'busy' }
  let last = 0
  const listeners = new Set<() => void>()
  function show(next: Found) {
    state = next
    for (const listener of listeners) listener()
  }
  return {
    read: () => state,
    subscribe(this: void, listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    search(this: void, query: string) {
      const turn = ++last
      show({ ...state, status: 'busy' })
      const asked = read(query)
      void asked.then(
        (view) => turn === last && show({ view, status: 'idle' }),
        () => turn === last && show({ ...state, status: 'failed' }),
      )
      return asked
    },
    followed(this: void, handle: string, on: boolean) {
      if (state.view) show({ ...state, view: followed(state.view, handle, on) })
    },
  }
}
