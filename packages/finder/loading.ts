import type { Destination } from './navigation.ts'
import type { PageShape } from './page-shape.ts'

// The app's shell while a page opens (#2148): the header and the tabs of her
// last shelves stay, and only the content area shows the page's skeleton.

/** A tab of the phone's bar and the TV's rail. */
export type Tab = Destination | 'download'

type Screen = {
  switching?: boolean
  kind: string
  search?: unknown
  tab?: Tab
  shell?: unknown
}

/** The page on its way, in place of the content. */
export type Opening = {
  kind: 'start'
  shape: PageShape
  /** Her shelves are on their way: a refused token sends her to the login. */
  shelves: boolean
  switching?: boolean
  tab?: Tab
  /** At a cold launch, her shell once the phone knows whose Início is on
   * its way (#2170). */
  shell?: unknown
}

const TABS: Readonly<Record<string, Tab>> = {
  sessions: 'sessions',
  session: 'sessions',
  friends: 'friends',
  downloads: 'download',
  library: 'download',
  unlock: 'download',
  menu: 'you',
  you: 'you',
  device: 'you',
  accounts: 'you',
  social: 'you',
}

/** The tab a screen lights; none on a screen without the shell. */
export function screenTab(screen: Screen): Tab | undefined {
  if (screen.kind === 'shelf') return screen.search ? 'explore' : 'today'
  // An error keeps the tab of the page that failed (#2170).
  if (screen.kind === 'start' || screen.kind === 'error') return screen.tab
  return TABS[screen.kind]
}

/** The shelf screen whose header and tabs stay on her other pages; the
 * picker, the login and the pairing leave it behind. Her Início on its way
 * at a cold launch brings its own. */
export function shellAfter<S extends Screen>(
  shell: S | undefined,
  screen: S,
): S | undefined {
  if (screen.kind === 'shelf') return screen
  if (screen.kind === 'start' && screen.switching) return undefined
  if (screen.kind === 'start' && screen.shell) return screen.shell as S
  if (['profiles', 'login', 'pair'].includes(screen.kind)) return undefined
  return shell
}

/** Where her shell shows its tabs (#2170): the phone's bar on every page
 * that lights a tab, and the TV's rail on every one but Início, whose own
 * menu is the rail. */
export function shellChrome({
  tab,
  television,
  catalog,
}: {
  tab: Tab | undefined | false
  television: boolean
  catalog: boolean
}) {
  return { tabs: !!tab && !television, rail: !!tab && television && !catalog }
}

/** The loading screen for a page opened from `current`: the tab she tapped,
 * or the one she was on. */
export function opening(
  current: Screen,
  {
    switching = false,
    shelves = false,
    shape,
    tab,
  }: { switching?: boolean; shelves?: boolean; shape?: PageShape; tab?: Tab },
): Opening {
  return {
    kind: 'start',
    shape: shape ?? (shelves ? 'home' : 'text'),
    shelves,
    ...(switching ? { switching } : { tab: tab ?? screenTab(current) }),
  }
}

/** The shelves she last saw with the same people, shown at once while the
 * new ones come. */
export function shelfMemory<T>() {
  const saved = new Map<string, T>()
  const key = (people: readonly string[], chooser: string) =>
    JSON.stringify([people, chooser])
  return {
    recall: (people: readonly string[], chooser: string) =>
      saved.get(key(people, chooser)),
    remember(people: readonly string[], chooser: string, shelves: T) {
      saved.set(key(people, chooser), shelves)
    },
  }
}

type Shown = { kind: string; viewers?: readonly { person: string }[] }

const sameViewers = (a: Shown, b: Shown) =>
  JSON.stringify(a.viewers?.map((v) => v.person)) ===
  JSON.stringify(b.viewers?.map((v) => v.person))

/** What she sees once a kept page came newer from the server (#2152): the
 * same people's shelves take the new rows, and keep the title or the search
 * she opened on them; the picker takes the new profiles. Any other page
 * stays as it is. */
export function freshScreen<S extends Shown>(current: S, next: S): S {
  if (current.kind !== next.kind) return current
  if (current.kind === 'profiles') return next
  if (current.kind !== 'shelf' || !sameViewers(current, next)) return current
  const { shelf } = next as S & { shelf: unknown }
  return { ...current, shelf }
}

/** Keep the same authorized viewer selection. A refused or superseded
 * request must never trigger another read for that profile. */
export async function recoveringShelves<T>(
  load: () => Promise<T>,
  fallback: T,
) {
  try {
    return { shelf: await load() }
  } catch (error) {
    if (
      !error ||
      typeof error !== 'object' ||
      !('code' in error) ||
      !['offline', 'timeout'].includes(String(error.code))
    )
      throw error
    return {
      shelf: fallback,
      recovery: shelfRecovery(load()),
    }
  }
}

export function shelfRecovery<T>(read: Promise<T>) {
  return read.then(
    (shelf) => ({ kind: 'ready' as const, shelf }),
    (failure: unknown) => ({
      kind:
        failure &&
        typeof failure === 'object' &&
        'code' in failure &&
        failure.code === 'pair'
          ? ('refused' as const)
          : ('failed' as const),
    }),
  )
}

/** A finished prediction may reorder cards under the reader's finger. */
export function predictionOrder<
  T extends { films: readonly { id: string }[]; computing?: boolean },
>(current: T, next: T, television: boolean): { results: T; offered?: T } {
  if (
    !television &&
    !next.computing &&
    current.films.length &&
    (current.films.length !== next.films.length ||
      current.films.some((card, i) => card.id !== next.films[i].id))
  )
    return { results: current, offered: next }
  return { results: next }
}
