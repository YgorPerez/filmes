// The Finder's home after "Quem está assistindo?" (#1953): a hero, the first
// of Para você, and the rows below it, in one order on the web, the phone and
// the TV. The host only draws what this decides.

import { youtubeId } from './youtube.ts'
import type { ShelfData } from './client.ts'
import type { HomeCard, HomePlace } from './home-place.ts'
import type { Film } from './screens.tsx'
import { heroAction } from './title-facts.ts'
import type { ShowState } from './show-state.ts'
import { cardInfo, type CardProgress } from './title-card.ts'
export { cardInfo, cardLabel, type CardProgress } from './title-card.ts'

export { homeLink } from './home-link.ts'

// Keep the detail open, but discard every row and pending response from the old group.
// Prefetch now. Deliver failures through the usual Home error and retry path.
export function groupShelf<P, Result>(
  viewers: P[],
  load: (viewers: P[], chooser: P) => Promise<Result>,
) {
  const chooser = viewers[0]
  const read = () => load(viewers, chooser)
  const ready = read().then(
    (result) => () => result,
    (error: unknown) => () => {
      throw error
    },
  )
  let first = true
  return {
    viewers,
    chooser,
    shelf: { title: '', films: [] },
    search: undefined,
    pending: async () => {
      if (!first) return read()
      first = false
      return (await ready)()
    },
  }
}

/** Leave the whole detail/search stack without reselecting the group or chooser. */
export function returnToShelf<
  T extends {
    kind: 'shelf'
    fromSession?: unknown
    from?: unknown
    exploredFrom?: unknown
    similar?: unknown
  },
>(screen: T) {
  const {
    fromSession: _,
    from: __,
    exploredFrom: ___,
    similar: ____,
    ...home
  } = screen
  return { ...home, film: undefined, search: undefined }
}

export type HomeFilm = {
  id: string
  title: string
  /** The official YouTube trailer the server found for the hero. */
  trailer?: string | null
}

export type HomeShelf<F> = {
  slug?: string
  title: string
  films: readonly F[]
}

export type HomeRow<F> = {
  key: string
  title: string
  films: readonly F[]
}

export const UPCOMING = 'proximos-episodios'

/** Upcoming episodes, Para você, the mood
 * Prateleiras in their order, then the lists, the Lançamentos, the Estreias de
 * séries (#4087) and the Aposta. Series close the home. */
const ORDER = [
  UPCOMING,
  'para-voce',
  '*',
  'da-sua-lista',
  'lancamentos',
  'estreias',
  'aposta',
]
const LAST = ['series']

function rank(slug: string | undefined) {
  if (slug && LAST.includes(slug)) return ORDER.length + LAST.indexOf(slug)
  const at = ORDER.indexOf(slug ?? '')
  return at < 0 ? ORDER.indexOf('*') : at
}

export function orderedShelves<S extends { slug?: string }>(
  shelves: readonly S[],
) {
  return [...shelves].sort((a, b) => rank(a.slug) - rank(b.slug))
}

/** What opens the whole list of a row: on the TV, a card after the last. */
export const SEE_ALL = { id: 'ver-todos', text: 'Ver todos' }

/** The list a row is the start of, as Explorar's filters: the Estreias de
 * séries are the Lançamentos with the shows alone, as on the site (#4087). */
export const listOf = (key: string): Record<string, string> | undefined =>
  key === 'estreias' ? { destaque: 'lancamentos', tipo: 'serie' } : undefined

export const START_TASTE = {
  title: 'Para começar',
  text: 'Abra um título que já viu e dê uma nota para ajudar o Finder a conhecer seu gosto.',
  dismiss: 'Agora não',
}

export const GROUP_TITLE = 'Para vocês'
export const CONTINUE_ALL = 'Ver todas'
export const CONTINUE_TITLE = 'Continuar assistindo'

/** The shelves once she removed `film` from Continuar assistindo: it is
 * hidden from this row only (#5188). */
export const withoutContinue = <
  S extends { unfinished?: readonly { id: string; position: number }[] },
>(
  shelf: S,
  film: string,
): S => ({
  ...shelf,
  unfinished: shelf.unfinished?.map((point) =>
    point.id === film ? { ...point, dismissed: true } : point,
  ),
})

/** Keep progress and broadcasts in place for undo or a rejected change.
 * A listed show can have a broadcast without any progress. */
export function withShowState<S extends Pick<ShelfData, 'home' | 'unfinished'>>(
  shelf: S,
  film: string,
  state: ShowState | null,
): S {
  const matches = (item: Film) => item.id === film
  const mark = <F extends Film>(item: F) =>
    matches(item) ? { ...item, state } : item
  const { unfinished, home } = shelf
  const upcoming = home?.shelves.find((row) => row.slug === UPCOMING)
  const progress = unfinished?.some(matches) ? unfinished.map(mark) : undefined
  const airing = upcoming?.films.some(matches)
  if (!progress && !airing) return shelf
  return {
    ...shelf,
    ...(progress && { unfinished: progress }),
    ...(home &&
      airing && {
        home: {
          ...home,
          shelves: home.shelves.map((row) =>
            row === upcoming ? { ...row, films: row.films.map(mark) } : row,
          ),
        },
      }),
  }
}

export function withProgress<F extends { id: string }>(
  film: F,
  points: readonly (CardProgress & { id: string })[],
) {
  return progressOf(
    film,
    points.find((p) => p.id === film.id),
  )
}

/** Back from a title, the compiler can reuse its poster and caption only if
 * the grid passes the same film. Keep each overlay for one progress snapshot,
 * by object so a fresh mark or other edit on the same id still reaches it. */
export function gridProgress(unfinished: ShelfData['unfinished']) {
  if (!unfinished?.length) return (film: Film) => film
  // Calendar and TV search leave Explore before it draws any grid cards.
  let points: Map<string, Film> | undefined
  const cards = new WeakMap<Film, Film>()
  return (film: Film) => {
    points ??= firstById(unfinished)
    const point = points.get(film.id)
    if (!point) return film
    const kept = cards.get(film)
    if (kept) return kept
    const card = progressOf(film, point)
    cards.set(film, card)
    return card
  }
}

function progressOf<F extends { id: string }>(film: F, point?: CardProgress) {
  return point
    ? {
        ...film,
        position: point.position,
        lengthMs: point.lengthMs,
        episode: point.episode,
        dismissed: point.dismissed,
      }
    : film
}

/** Before hydration the server cannot know the viewer’s local hour. */
export function withoutAiringTime<F extends CardProgress>(film: F): F {
  return film.airing?.airsAt
    ? { ...film, airing: { ...film.airing, airsAt: null } }
    : film
}

/** A dismissed episode is no longer an offer to play now. */
export function upcomingFilms<F extends { id: string } & CardProgress>(
  films: readonly F[],
  unfinished: readonly ({ id: string } & CardProgress)[] = [],
) {
  const excluded = new Set(
    unfinished
      .filter(
        (film) => film.state || (film.episode && cardInfo(film).continuing),
      )
      .map((film) => film.id),
  )
  return films.filter((film) => !film.state && !excluded.has(film.id))
}

/** The first of each id. Início looks for each of its titles among all she has
 * started, too slow one by one on the Fire Stick (#4874). */
function firstById<F extends { id: string }>(films: readonly F[]) {
  const first = new Map<string, F>()
  for (const film of films) if (!first.has(film.id)) first.set(film.id, film)
  return first
}

/**
 * The rows of the home. `group` is the group's recommendation: in a group
 * it takes Para você's place, and the other rows stay the chooser's, which
 * the server already kept to the group's youngest child (#1957).
 */
export function homeRows<F extends { id: string } & CardProgress>({
  shelves,
  unfinished = [],
  group,
  chooser,
}: {
  shelves: readonly HomeShelf<F>[]
  unfinished?: readonly F[]
  chooser?: string
  group?: readonly F[]
}): HomeRow<F>[] {
  // Array#sort is stable: rows of one rank keep the server's order.
  const sorted = orderedShelves(shelves)
  const own = sorted.filter((shelf) => !group || shelf.slug !== 'para-voce')
  const personal = (title: string) =>
    group && chooser ? title + ' · ' + chooser : title
  const recent = new Map<string, F>()
  for (const film of unfinished) {
    if (cardInfo(film).continuing && !recent.has(film.id))
      recent.set(film.id, film)
    if (recent.size === 10) break
  }
  const rows: HomeRow<F>[] = [
    {
      key: 'continuar',
      title: personal(CONTINUE_TITLE),
      films: [...recent.values()],
    },
    ...(group ? [{ key: 'grupo', title: GROUP_TITLE, films: group }] : []),
    ...own.map((shelf, index) => ({
      key: shelf.slug ?? 'row-' + index,
      title: personal(shelf.title),
      films:
        shelf.slug === UPCOMING
          ? upcomingFilms(shelf.films, unfinished)
          : shelf.films,
    })),
  ]
  const points = firstById(unfinished)
  return rows
    .filter((row) => row.films.length > 0)
    .map((row) => ({
      ...row,
      films:
        row.key === UPCOMING || row.key === 'continuar'
          ? row.films
          : row.films.map((f) => progressOf(f, points.get(f.id))),
    }))
}

/** The rows of `shelf`, in the map's order (#1953): Continuar assistindo, Para
 * você (the group's in a group), the moods, Da sua lista, Lançamentos and
 * Aposta. */
export function shelfRows(shelf: ShelfData, chooser: string): HomeRow<Film>[] {
  const films = firstById([
    ...shelf.films,
    ...(shelf.rows ?? []).flatMap((row) => row.films),
    ...(shelf.series ?? []),
  ])
  const unfinished = (shelf.unfinished ?? []).map((f) => ({
    ...films.get(f.id),
    ...f,
    // The other rows may be older than this one (#3422): she may have gone
    // back to it since.
    state: f.state,
    // A future date is a fact of its own row, never of Continue.
    airing: undefined,
  }))
  if (shelf.home)
    return homeRows({
      shelves: shelf.home.shelves,
      unfinished,
      group: shelf.home.group,
      chooser,
    })
  return homeRows({
    shelves: [
      { slug: 'para-voce', title: shelf.title, films: shelf.films },
      ...(shelf.rows ?? []),
      { slug: 'series', title: 'Séries para você', films: shelf.series ?? [] },
    ],
    unfinished,
  })
}

/** The hero: the first of Para você (the group's, in a group), else the
 * first title the home has, else none. */
export function heroRow<F>(rows: readonly HomeRow<F>[]) {
  const lead = rows.find(
    (row) => row.key === 'grupo' || row.key === 'para-voce',
  )
  return (
    lead ??
    rows.find((row) => row.key !== 'continuar' && row.key !== UPCOMING) ??
    rows.find((row) => row.key === 'continuar')
  )
}

export function homeHero<F>(rows: readonly HomeRow<F>[]): F | undefined {
  return heroRow(rows)?.films[0]
}

/** The row the hero opened, under a hero that stands still (the site, the
 * phone): its film goes to the row's end, so one poster does not show twice
 * on the first screen (#2947). The TV has no hero (#3955). */
export const behindHero = <F>(films: readonly F[]): readonly F[] =>
  films.length > 1 ? [...films.slice(1), films[0]!] : films

export function homeFeature<F>(
  rows: readonly HomeRow<F>[],
  attendees?: readonly string[],
) {
  if (attendees?.length)
    return {
      kind: 'session' as const,
      title: 'Sessão de hoje',
      attendees:
        attendees.length === 1
          ? attendees[0]!
          : attendees.slice(0, -1).join(', ') + ' e ' + attendees.at(-1),
      action: 'Voltar para a Sessão',
    }
  const lead = heroRow(rows)
  const film = lead?.films[0]
  if (lead && film)
    return { kind: 'recommendation' as const, title: lead.title, film }
}

export type TrailerDevice = {
  /** `navigator.deviceMemory` in GB, where the browser tells it. */
  memory?: number
  /** Android's `isLowRamDevice`, or the browser's Save-Data. */
  lowMemory?: boolean
  saveData?: boolean
  reducedMotion?: boolean
}

/** Below this, a device is low on memory: a muted video behind the rows
 * costs more than it gives. */
export const TRAILER_MIN_MEMORY_GB = 4

/** How the hero's trailer starts (#1953, #2971): by itself after a still
 * moment; only when she asks for it, on a device low on memory or with
 * Save-Data or reduced motion; or never, with no trailer to play. */
export function trailerStart(
  trailer: string | null | undefined,
  device: TrailerDevice,
): 'itself' | 'asked' | 'never' {
  if (!youtubeId(trailer)) return 'never'
  return trailerAffordable(device) ? 'itself' : 'asked'
}

/** Whether a trailer may start by itself on this device. */
export const trailerAffordable = (device: TrailerDevice) =>
  !(
    device.lowMemory ||
    device.saveData ||
    device.reducedMotion ||
    (device.memory !== undefined && device.memory < TRAILER_MIN_MEMORY_GB)
  )

/** A refreshed shelf can lose the title or shrink past the old column. */
export function restoreCard<T extends { id: string }>(
  cards: readonly T[],
  id?: string,
  index = 0,
) {
  return (
    cards.find((card) => card.id === id) ??
    cards[Math.min(index, cards.length - 1)]
  )
}

/** The card she is on, as the rows have it now: a refreshed shelf brings its
 * new place, and one that left the row is not shown (#2884). */
export function shownCard<F extends { id: string }>(
  rows: readonly HomeRow<F>[],
  shown?: { id: string; row: string },
) {
  const row = rows.find(({ key }) => key === shown?.row)
  // On Ver todos, the card before it.
  const film =
    shown?.id === SEE_ALL.id
      ? row?.films.at(-1)
      : row?.films.find(({ id }) => id === shown?.id)
  return row && film && { film, row: row.key }
}

/** Where on the page the shelf of `at` is, or was when the rows have it no
 * more. */
const shelfAt = <F>(rows: readonly HomeRow<F>[], at: HomeCard) => {
  const here = rows.findIndex(({ key }) => key === at.row)
  return here < 0 ? Math.min(at.number, rows.length - 1) : here
}

/** The card the TV's Início opens on (#3327): the one she left, or what the
 * shelves have in its place (#3422); the first of the page when she has been
 * on none (#3421). */
export function openingTitle<F extends { id: string }>(
  rows: readonly HomeRow<F>[],
  at?: HomeCard,
) {
  const row = rows[at ? shelfAt(rows, at) : 0]
  // The same title is in other shelves too: it is her card in its own alone.
  const id = row?.key === at?.row ? at?.id : undefined
  const film = row && restoreCard(row.films, id, at?.index)
  return row && film && { film, row: row.key }
}

/** Tonight's session takes the remote until she has been on a card. */
export function homeLanding<F extends { id: string }>(
  rows: readonly HomeRow<F>[],
  place: HomePlace,
  lastCard: HomeCard | undefined,
  takesFocus: boolean,
  session: boolean,
) {
  const first = session && !lastCard ? undefined : openingTitle(rows, lastCard)
  const focusOn = takesFocus ? first : undefined
  // Android can start a slide to the replacement's old top as it removes
  // the focused card (#5022). As on entry (#3963), let the shelf position
  // itself after layout. The next arrow scrolls normally.
  const replaced = lastCard && !shownCard(rows, lastCard)
  return {
    first,
    focusOn,
    scrollsChildToFocus: () =>
      !focusOn || (place.landed() && (!replaced || place.last() !== lastCard)),
  }
}

/** Which card of the TV's rows is open (#3955): the one she is on, or what the
 * page opens on, or none while tonight's Sessão has the focus. */
export function openTitle<F extends { id: string }>(
  rows: readonly HomeRow<F>[],
  on?: { id: string; row: string },
  opens?: { film: F; row: string },
) {
  return shownCard(rows, on) ?? opens
}

/** Whether a card is the open one. The rows are gone through once for each place
 * she gets to: every card on the page asks at each step (#4277). */
export function openCheck<F extends { id: string }>(
  rows: readonly HomeRow<F>[],
  last: () => HomeCard | undefined,
  opens?: { film: F; row: string },
) {
  let at: HomeCard | undefined
  let open = openTitle(rows, at, opens)
  return (row: string, id: string) => {
    const now = last()
    if (now !== at) {
      at = now
      open = openTitle(rows, at, opens)
    }
    return open?.row === row && open.film.id === id
  }
}

/** Whether new rows put the card she is on somewhere else, or took it out. */
export function cardMoved<F extends { id: string }>(
  before: readonly HomeRow<F>[],
  after: readonly HomeRow<F>[],
  { id, row }: HomeCard,
) {
  const spot = (rows: readonly HomeRow<F>[]) => {
    const number = rows.findIndex(({ key }) => key === row)
    const films = rows[number]?.films
    const index =
      (id === SEE_ALL.id
        ? films?.length
        : films?.findIndex((film) => film.id === id)) ?? -1
    return index < 0 ? undefined : number + '/' + index
  }
  const now = spot(after)
  return !now || now !== spot(before)
}

/** Progress can appear on several shelves. Only Continue makes playback primary. */
export function cardActions(
  film: CardProgress & { kind?: string | null },
  row: string,
) {
  const action = heroAction(film)
  return {
    primary:
      row === 'continuar' && action.resume && !film.unavailable
        ? 'play'
        : 'details',
    play: action.playsAtOnce && !film.unavailable ? action.label : null,
    details: 'Ver detalhes',
  } as const
}
