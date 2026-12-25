// What each page reads of the app's state (#3477). `useApp` holds all of it,
// and handed whole to a page it drew that page at every change. A page with a
// part here is drawn again only by a change of what is in it.

function part<Name extends string>(names: readonly Name[]) {
  return <State extends Record<Name, unknown>>(state: State) =>
    Object.fromEntries(names.map((name) => [name, state[name]])) as Pick<
      State,
      Name
    >
}

/** Início's. */
export const homePart = part([
  'askFilm',
  'downloads',
  'goTo',
  'homeResume',
  'household',
  'library',
  'marks',
  'open',
  'place',
  'playback',
  'setScreen',
  'setSelected',
  'setUnanswered',
  'skip',
  'skipped',
  'watch',
])

/** Her ways from one page to another. */
export const ACTIONS = ['askFilm', 'downloads', 'goTo', 'library'] as const

type Actions = Record<string, (...args: never[]) => unknown>

/** The actions the hook makes again at each drawing, as ones that never
 * change and do what the ones kept last do: for a press, never for what a page
 * draws with. */
export function latestActions<A extends Actions>(
  names: readonly (keyof A & string)[],
) {
  let last: A | undefined
  return {
    actions: Object.fromEntries(
      names.map((name) => [name, (...args: never[]) => last?.[name]!(...args)]),
    ) as A,
    keep(next: A) {
      last = next
    },
  }
}
