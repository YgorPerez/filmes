// The Finder's home after "Quem está assistindo?" (#1953): a hero, the first
// of Para você, and the rows below it, in one order on the web, the phone and
// the TV. The host only draws what this decides.

import { heroAction } from './title-facts.ts'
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
    recovery: undefined,
    failedShelves: false,
    pending: async () => {
      if (!first) return read()
      first = false
      return (await ready)()
    },
  }
}

/** Leave the whole detail/search stack without reselecting the group or chooser. */
export function returnToShelf<
  T extends { kind: 'shelf'; fromSession?: unknown; from?: unknown },
>(screen: T) {
  const { fromSession: _, from: __, ...home } = screen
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

/** Where a row of the server's goes: Para você first, the mood
 * Prateleiras in their order, then the lists, the Lançamentos and the
 * Aposta. Series close the home. */
const ORDER = ['para-voce', '*', 'da-sua-lista', 'lancamentos', 'aposta']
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

export const START_TASTE = {
  title: 'Para começar',
  text: 'Abra um filme que já viu e dê uma nota para ajudar o Finder a conhecer seu gosto.',
  dismiss: 'Agora não',
}

export const GROUP_TITLE = 'Para vocês'
export const CONTINUE_TITLE = 'Continuar assistindo'

export function withProgress<F extends { id: string }>(
  film: F,
  points: readonly (CardProgress & { id: string })[],
) {
  const point = points.find((p) => p.id === film.id)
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
  const rows: HomeRow<F>[] = [
    {
      key: 'continuar',
      title: personal(CONTINUE_TITLE),
      films: unfinished.filter((f) => cardInfo(f).continuing),
    },
    ...(group ? [{ key: 'grupo', title: GROUP_TITLE, films: group }] : []),
    ...own.map((shelf, index) => ({
      key: shelf.slug ?? 'row-' + index,
      title: personal(shelf.title),
      films: shelf.films,
    })),
  ]
  return rows
    .filter((row) => row.films.length > 0)
    .map((row) => ({
      ...row,
      films: row.films.map((f) => withProgress(f, unfinished)),
    }))
}

/** The hero: the first of Para você (the group's, in a group), else the
 * first title the home has, else none. */
export function heroRow<F>(rows: readonly HomeRow<F>[]) {
  const lead = rows.find(
    (row) => row.key === 'grupo' || row.key === 'para-voce',
  )
  return lead ?? rows.find((row) => row.key !== 'continuar') ?? rows[0]
}

export function homeHero<F>(rows: readonly HomeRow<F>[]): F | undefined {
  return heroRow(rows)?.films[0]
}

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

/** Whether the hero's trailer starts by itself. Never without a trailer,
 * on a device low on memory, with Save-Data or reduced motion: there the
 * hero stays a still and "Ver trailer" starts it on request. */
export function trailerAutoplay(
  trailer: string | null | undefined,
  device: TrailerDevice,
) {
  if (!youtubeId(trailer)) return false
  if (device.lowMemory || device.saveData || device.reducedMotion) return false
  return device.memory === undefined || device.memory >= TRAILER_MIN_MEMORY_GB
}

const YOUTUBE =
  /^https:\/\/(?:www\.)?youtube\.com\/watch\?v=([\w-]{6,20})$|^https:\/\/youtu\.be\/([\w-]{6,20})$/

/** The YouTube video id of a trailer link the server sent, or null. */
export function youtubeId(trailer: string | null | undefined) {
  const match = trailer ? YOUTUBE.exec(trailer) : null
  return match ? (match[1] ?? match[2] ?? null) : null
}

/** The privacy-enhanced embed of the trailer: muted, without controls or
 * related videos, looping, inline on a phone. */
export function trailerEmbed(trailer: string | null | undefined) {
  const id = youtubeId(trailer)
  if (!id) return null
  const params = new URLSearchParams({
    autoplay: '1',
    mute: '1',
    controls: '0',
    loop: '1',
    playlist: id,
    playsinline: '1',
    rel: '0',
    modestbranding: '1',
    disablekb: '1',
    iv_load_policy: '3',
  })
  return `https://www.youtube-nocookie.com/embed/${id}?${params}`
}

/** The same movie can occur in Continuar, Para você and a mood row. */
export function focusRow<F extends { id: string }>(
  rows: readonly HomeRow<F>[],
  selected?: string,
  key?: string,
) {
  const contains = (row: HomeRow<F>) => row.films.some((f) => f.id === selected)
  return (
    rows.find((row) => row.key === key && row.films.length) ??
    rows.find(contains) ??
    rows[0]
  )
}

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
  const film = row?.films.find(({ id }) => id === shown?.id)
  return row && film && { film, row: row.key }
}

/** Progress can appear on several shelves. Only Continue makes playback primary. */
export function cardActions(
  film: CardProgress & { kind?: string | null },
  row: string,
) {
  const action = heroAction(film)
  return {
    primary: row === 'continuar' && action.resume ? 'play' : 'details',
    play: action.playsAtOnce ? action.label : null,
    details: 'Ver detalhes',
  } as const
}
