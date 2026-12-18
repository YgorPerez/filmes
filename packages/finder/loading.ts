import type { PageShape } from './page-shape.ts'

// The app's shell while a page opens (#2148): the header and the tabs of her
// last shelves stay, and only the content area shows the page's skeleton.

/** A tab of the phone's bar and the TV's rail. */
export type Tab = 'today' | 'explore' | 'download' | 'you'

type Screen = { kind: string; search?: unknown; tab?: Tab }

/** The page on its way, in place of the content. */
export type Opening = {
  kind: 'start'
  shape: PageShape
  /** Her shelves are on their way: a refused token sends her to the login. */
  shelves: boolean
  tab?: Tab
}

const TABS: Readonly<Record<string, Tab>> = {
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
  if (screen.kind === 'start') return screen.tab
  return TABS[screen.kind]
}

/** The shelf screen whose header and tabs stay on her other pages; the
 * picker, the login and the pairing leave it behind. */
export function shellAfter<S extends Screen>(
  shell: S | undefined,
  screen: S,
): S | undefined {
  if (screen.kind === 'shelf') return screen
  if (['profiles', 'login', 'pair'].includes(screen.kind)) return undefined
  return shell
}

/** The loading screen for a page opened from `current`: the tab she tapped,
 * or the one she was on. */
export function opening(
  current: Screen,
  {
    shelves = false,
    shape,
    tab,
  }: { shelves?: boolean; shape?: PageShape; tab?: Tab },
): Opening {
  return {
    kind: 'start',
    shape: shape ?? (shelves ? 'home' : 'text'),
    shelves,
    tab: tab ?? screenTab(current),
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
