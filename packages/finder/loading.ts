import { deadline } from './page-read.ts'
import type { DeviceDestination } from './navigation.ts'
import type { PageShape } from './page-shape.ts'

// The app's shell while a page opens (#2148): the tabs of her last shelves stay, and only the content area shows the page's skeleton.

/** A tab of the phone's bar and the TV's rail. */
export type Tab = DeviceDestination

type Screen = {
  switching?: boolean
  entering?: boolean
  kind: string
  search?: unknown
  tab?: Tab
  shell?: unknown
  /** A title on the shelf screen, and the page she opened it from. */
  film?: unknown
  from?: unknown
  fromSession?: unknown
  back?: unknown
  /** The Você that opened it. */
  menu?: unknown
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
  /** Another profile, which the server has not taken yet (#3671): the shell
   * keeps its place, with nobody in it. */
  entering?: boolean
}

const TABS: Readonly<Record<string, Tab>> = {
  sessions: 'sessions',
  session: 'sessions',
  ask: 'sessions',
  friends: 'friends',
  menu: 'you',
  household: 'you',
  you: 'you',
  downloads: 'you',
  library: 'you',
  unlock: 'you',
  device: 'you',
  reports: 'you',
  services: 'you',
  about: 'you',
  accounts: 'you',
  social: 'you',
  import: 'you',
  site: 'you',
  connect: 'you',
}

/** The tab a screen lights; none on a screen without the shell. */
export function screenTab(screen: Screen): Tab | undefined {
  if (screen.kind === 'shelf') {
    if (screen.film && screen.fromSession) return 'sessions'
    if (screen.film && screen.from) return screenTab(screen.from as Screen)
    return screen.search ? 'explore' : 'today'
  }
  // Over the title that opened it (#3818).
  if (screen.kind === 'facet' || screen.kind === 'name')
    return screenTab(screen.back as Screen)
  // A page of Você on the phone, and an item of the TV's menu (#3684).
  if (screen.kind === 'toWatch') return screen.menu ? 'you' : 'toWatch'
  // An error keeps the tab of the page that failed (#2170).
  if (screen.kind === 'start' || screen.kind === 'error') return screen.tab
  return TABS[screen.kind]
}

/** The shelf screen whose tabs stay on her other pages; the
 * picker, the login and the pairing leave it behind. Her Início on its way
 * at a cold launch brings its own. */
export function shellAfter<S extends Screen & { back?: unknown }>(
  shell: S | undefined,
  screen: S,
): S | undefined {
  if (screen.kind === 'shelf') return screen
  // Its shelves know what she played or took out from here (#3684).
  if (['toWatch', 'menu'].includes(screen.kind) && screen.back)
    return screen.back as S
  if (screen.kind === 'start' && screen.switching) return undefined
  if (screen.kind === 'start' && screen.shell) return screen.shell as S
  if (screen.kind === 'start' && screen.entering) return undefined
  if (['profiles', 'login', 'pair'].includes(screen.kind)) return undefined
  return shell
}

/** On the way to another profile or to the picker: whoever was in has left, and
 * nothing of theirs stays under the wait (#3671). */
export function nobodyIn(screen: Screen): boolean {
  return screen.kind === 'start' && !!(screen.entering || screen.switching)
}

/** The screen she is on, with the shell behind it. */
export type AppScreen<S> = { screen: S; shell?: S }

/** What the app shows after `next`, a screen or what makes one of hers. With
 * nothing new it is the same object, or React would draw the whole app again
 * at each percent of a download (#3470). */
export function shownAfter<S extends Screen & { back?: unknown }>(
  shown: AppScreen<S>,
  next: S | ((screen: S) => S),
): AppScreen<S> {
  const screen = typeof next === 'function' ? next(shown.screen) : next
  const shell =
    screen.kind === 'you' && !screen.back
      ? undefined
      : shellAfter(shown.shell, screen)
  return screen === shown.screen && shell === shown.shell
    ? shown
    : { screen, shell }
}

/** Where her shell shows its tabs (#2170): the phone's bar on every page
 * that lights a tab, and the TV's one menu (`rail`) on every one, Início
 * included (#3327), but O que assistir? (`ask`), whose pane stands there. */
export function shellChrome({
  tab,
  television,
  ask,
}: {
  tab: Tab | undefined | false
  television: boolean
  ask: boolean
}) {
  return { tabs: !!tab && !television, rail: !!tab && television && !ask }
}

/** The loading screen for a page opened from `current`: the tab she tapped,
 * or the one she was on. */
export function opening(
  current: Screen,
  {
    switching = false,
    entering = false,
    shelves = false,
    shape,
    tab,
  }: {
    switching?: boolean
    entering?: boolean
    shelves?: boolean
    shape?: PageShape
    tab?: Tab
  },
): Opening {
  return {
    kind: 'start',
    shape: shape ?? (shelves ? 'home' : 'text'),
    shelves,
    ...(entering && { entering }),
    ...(switching ? { switching } : { tab: tab ?? screenTab(current) }),
  }
}

/** A page on its way in its shape, lighting the tab the page itself lights:
 * the Sessões and a Sessão light Sessões, not Início (#2711). */
export function pageOpening(kind: string, shape: PageShape) {
  return { shape, tab: TABS[kind] }
}

/** Início again (#2711): a home whose load is still on its way shows the
 * shelves she last saw with these people at once and takes the new ones in
 * place; with none saved, the load opens behind the skeleton. */
export function homeReturn<S extends { shelf: unknown; pending?: unknown }>(
  screen: S,
  saved: S['shelf'] | undefined,
):
  | { show: S; refresh?: NonNullable<S['pending']> }
  | { open: NonNullable<S['pending']> } {
  if (!screen.pending) return { show: screen }
  if (saved === undefined) return { open: screen.pending }
  return {
    show: { ...screen, shelf: saved, pending: undefined },
    refresh: screen.pending,
  }
}

/** Where a kept answer stays between launches (#3416). */
export type AnswerDisk<T> = {
  read(person: string): Promise<T | undefined>
  write(person: string, answer: T): Promise<void>
  /** Today, as `YYYY-MM-DD`. */
  today(): string
  /** What still holds of an answer kept on another day, or on the disk; the
   * same object when all of it does. */
  on(answer: T, today: string): T
}

/** The last answer of a read, per person, there at once on her next visit
 * while the read runs again (#2711); a failed read keeps the last one. With a
 * `disk` it is there on the next launch too, once recalled. The same answer
 * again is the same object, so nothing is drawn for it. */
export function keptAnswer<T>(
  read: (person: string) => Promise<T>,
  disk?: AnswerDisk<T>,
) {
  type Kept = {
    last(): T | undefined
    /** Takes the answer of an earlier launch, when there is one. */
    recall(): Promise<void>
    /** As `recall`; with nothing kept that says how today is, the answer
     * itself, for `limitMs` at most. */
    ready(limitMs: number): Promise<void>
    read(): Promise<T>
  }
  const kept = new Map<string, Kept>()
  function keep(person: string) {
    let last: T | undefined
    let day: string | undefined
    // Forgotten while a read was on its way: its answer is not kept.
    const held = () => kept.get(person) === answer
    const answer: Kept = {
      last() {
        const today = disk?.today()
        if (disk && today && last !== undefined && day !== today) {
          last = disk.on(last, today)
          day = today
        }
        return last
      },
      async recall() {
        if (!disk || last !== undefined) return
        // Not read, the page waits for the server's answer, as with none kept.
        const saved = await disk.read(person).catch(() => undefined)
        if (held()) last ??= saved
      },
      async ready(limitMs) {
        await answer.recall()
        const kept = last
        if (kept !== undefined && answer.last() === kept) return
        // Late or failed, the page opens without it and asks again itself.
        await deadline(answer.read(), limitMs).catch(() => undefined)
      },
      async read() {
        const came = await read(person)
        if (!held()) return came
        if (JSON.stringify(came) !== JSON.stringify(last)) last = came
        day = disk?.today()
        // Not kept, the next launch opens without it.
        void disk?.write(person, came).catch(() => undefined)
        return last ?? came
      },
    }
    kept.set(person, answer)
    return answer
  }
  return Object.assign((person: string) => kept.get(person) ?? keep(person), {
    /** Hers, or everyone's. */
    forget(person?: string) {
      if (person === undefined) kept.clear()
      else kept.delete(person)
    },
  })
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

/** A finished prediction may reorder cards under the reader's finger. */
export function predictionOrder<
  T extends { films: readonly { id: string }[]; computing?: boolean },
>(current: T, next: T): { results: T; offered?: T } {
  if (
    !next.computing &&
    current.films.length &&
    (current.films.length !== next.films.length ||
      current.films.some((card, i) => card.id !== next.films[i].id))
  )
    return { results: current, offered: next }
  return { results: next }
}
