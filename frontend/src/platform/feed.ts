// The Feed page (#599, map #459): what the Pessoas she follows wrote in the
// Diário, the Listas they made or changed (`feed`, #598) and the films their
// Sessões chose (#1681, map #1676), each with the poster of its film (of a
// Lista, the first one's) and its Curtidas and comments (#1039); and under
// the timeline "Também viram" (`feedWatched`), what each of them watched
// without a day, a row of posters each. The engine already passed every
// item through the Visibilidade. Server only.

import {
  feed,
  FEED_PAGE_SIZE,
  feedWatched,
  filmCovers,
  filmTileMeta,
  socialCounts,
  watchedTarget,
  type Engine,
  type FeedItem,
  type FeedPerson,
  type FilmTileMeta,
  type WatchedMark,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

/** An item's Curtidas and comments, as the viewer sees them. */
export type FeedCounts = { readonly hearts: number; readonly comments: number }

/** An item with the poster of its film, the Catálogo's Portuguese title
 * when it has one, and its counts when they could be read. */
export type FeedCard = FeedItem & {
  poster: string | null
  counts?: FeedCounts
}

export type FeedScreenPage = {
  items: readonly FeedCard[]
  /** The `before` of the next page; null on the last. */
  next: string | null
}

/** The item a Curtida or a comment is about: a Sessão pick's is her
 * watched mark of the film (#1678). */
const targetOf = (item: FeedItem) =>
  item.kind === 'diary'
    ? `diary:${item.entry.id}`
    : item.kind === 'list'
      ? `list:${item.list.id}`
      : watchedTarget(item.person.handle, item.pick.film)

/** The counts of each item by target; none when the engine fails (logged),
 * the Feed showing without them. */
async function countsOf(
  engine: Engine,
  targets: readonly string[],
  viewer: string,
): Promise<ReadonlyMap<string, FeedCounts>> {
  if (targets.length === 0) return new Map()
  const outcome = await engine.run(
    socialCounts({ targets: [...targets], viewer }),
  )
  if (outcome.exitCode !== 0) {
    logEngineError(outcome)
    return new Map()
  }
  return new Map(
    outcome.output.map((c) => [
      c.target,
      { hearts: c.hearts, comments: c.comments },
    ]),
  )
}

const filmOf = (item: FeedItem) =>
  item.kind === 'diary'
    ? item.entry.film
    : item.kind === 'list'
      ? item.list.preview[0]?.film
      : item.pick.film

async function tileMetaById(
  engine: Engine,
  ids: readonly string[],
): Promise<ReadonlyMap<string, FilmTileMeta>> {
  if (ids.length === 0) return new Map()
  const tiles = await engine.run(filmTileMeta(ids))
  return new Map(tiles.exitCode === 0 ? tiles.output.map((t) => [t.id, t]) : [])
}

/** A page of `viewer`'s Feed after `before`; null when the engine cannot
 * run. */
export async function feedPage(
  engine: Engine,
  viewer: string,
  before?: string,
  limit = FEED_PAGE_SIZE,
): Promise<FeedScreenPage | null> {
  const page = await engine.run(
    feed({ viewer, limit, ...(before !== undefined && { before }) }),
  )
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const { items } = page.output
  const films = items.flatMap((item) => filmOf(item) ?? [])
  const [cards, counts] = await Promise.all([
    tileMetaById(engine, films),
    countsOf(engine, items.map(targetOf), viewer),
  ])
  return {
    next: page.output.next,
    items: items.map((item): FeedCard => {
      const film = filmOf(item)
      const card = film === undefined ? undefined : cards.get(film)
      const poster = card?.poster ?? null
      const count = counts.get(targetOf(item))
      const extra = { poster, ...(count && { counts: count }) }
      if (item.kind === 'list') return { ...item, ...extra }
      if (item.kind === 'session')
        return {
          ...item,
          pick: { ...item.pick, title: card?.title ?? item.pick.title },
          ...extra,
        }
      return {
        ...item,
        entry: { ...item.entry, title: card?.title ?? item.entry.title },
        ...extra,
      }
    }),
  }
}

/** A film of "Também viram" or of the Perfil's "Já viu": the mark, its
 * poster and, when someone reacted to it, its Curtidas and comments. */
export type WatchedCard = WatchedMark & {
  poster: string | null
  counts?: FeedCounts
}

/** One row of "Também viram": whose, her newest films and how many she
 * has in all. */
export type WatchedRow = {
  person: FeedPerson
  films: readonly WatchedCard[]
  total: number
}

/** Her marks with their posters and counts; without them where the engine
 * could not give them (logged). */
export async function watchedCards(
  engine: Engine,
  marks: ReadonlyArray<{ handle: string; films: readonly WatchedMark[] }>,
  viewer: string | null,
): Promise<WatchedCard[][]> {
  const films = [...new Set(marks.flatMap((m) => m.films.map((f) => f.film)))]
  const targets = marks.flatMap((m) =>
    m.films.map((f) => watchedTarget(m.handle, f.film)),
  )
  const [covers, counts] = await Promise.all([
    films.length === 0
      ? null
      : engine.run(filmCovers({ films })).then((outcome) => {
          if (outcome.exitCode === 0) return outcome.output
          logEngineError(outcome)
          return null
        }),
    viewer === null
      ? new Map<string, FeedCounts>()
      : countsOf(engine, targets, viewer),
  ])
  return marks.map((m) =>
    m.films.map((film): WatchedCard => {
      const count = counts.get(watchedTarget(m.handle, film.film))
      return {
        ...film,
        poster: covers?.[film.film] ?? null,
        ...(count &&
          (count.hearts > 0 || count.comments > 0) && {
            counts: count,
          }),
      }
    }),
  )
}

/** The first rows of `viewer`'s "Também viram"; none when the engine
 * cannot run (logged), the Feed showing without them. */
export async function watchedRows(
  engine: Engine,
  viewer: string,
): Promise<WatchedRow[]> {
  const page = await engine.run(feedWatched({ viewer }))
  if (page.exitCode !== 0) {
    logEngineError(page)
    return []
  }
  const { rows } = page.output
  const cards = await watchedCards(
    engine,
    rows.map((row) => ({ handle: row.person.handle, films: row.films })),
    viewer,
  )
  return rows.map((row, at) => ({
    person: row.person,
    films: cards[at] ?? [],
    total: row.total,
  }))
}

/** The Feed for the app. */
export const appFeedPage = (viewer: string, before?: string) =>
  feedPage(appEngine(), viewer, before)

/** "Também viram" for the app. */
export const appWatchedRows = (viewer: string) =>
  watchedRows(appEngine(), viewer)
