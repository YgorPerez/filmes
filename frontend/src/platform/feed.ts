// The Feed page (#599, map #459; from the Histórico since #1746, map
// #1740): what the Pessoas she follows watched, from every source, and the
// Listas they made or changed (`feed`), each with the poster of its film (of
// a Lista or an import day, the first one's), the Catálogo's Portuguese
// title and its Curtidas and comments (#1039). The engine already passed
// every item through the Visibilidade. Server only.

import {
  feed,
  FEED_PAGE_SIZE,
  filmCovers,
  socialCounts,
  watchedTarget,
  type Engine,
  type FeedItem,
  type WatchedMark,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import { cardsById } from './session-link'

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

/** The item a Curtida or a comment is about: a watch's own (its Diário
 * entry, or her watched mark of the film, #1678); an import day has none
 * until its page comes (#1747). */
const targetOf = (item: FeedItem): string | null => {
  switch (item.kind) {
    case 'diary':
      return `diary:${item.entry.id}`
    case 'list':
      return `list:${item.list.id}`
    case 'imports':
      return null
    default:
      return item.watch.target
  }
}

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

const filmOf = (item: FeedItem): string | undefined => {
  switch (item.kind) {
    case 'diary':
      return item.entry.film
    case 'list':
      return item.list.preview[0]?.film
    case 'imports':
      return item.watches[0]?.film
    default:
      return item.watch.film
  }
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
  const films = items.flatMap((item) =>
    item.kind === 'imports'
      ? item.watches.map((watch) => watch.film)
      : (filmOf(item) ?? []),
  )
  const targets = items.flatMap((item) => targetOf(item) ?? [])
  const [cards, counts] = await Promise.all([
    cardsById(engine, films),
    countsOf(engine, targets, viewer),
  ])
  const titled = <T extends { film: string; title: string }>(watch: T): T => ({
    ...watch,
    title: cards.get(watch.film)?.title ?? watch.title,
  })
  return {
    next: page.output.next,
    items: items.map((item): FeedCard => {
      const film = filmOf(item)
      const poster = (film && cards.get(film)?.poster) ?? null
      const target = targetOf(item)
      const count = target === null ? undefined : counts.get(target)
      const extra = { poster, ...(count && { counts: count }) }
      switch (item.kind) {
        case 'list':
          return { ...item, ...extra }
        case 'diary':
          return { ...item, entry: titled(item.entry), ...extra }
        case 'imports':
          return { ...item, watches: item.watches.map(titled), ...extra }
        default:
          return { ...item, watch: titled(item.watch), ...extra }
      }
    }),
  }
}

/** A film of the Perfil's "Já viu": the mark, its
 * poster and, when someone reacted to it, its Curtidas and comments. */
export type WatchedCard = WatchedMark & {
  poster: string | null
  counts?: FeedCounts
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

/** The Feed for the app. */
export const appFeedPage = (viewer: string, before?: string) =>
  feedPage(appEngine(), viewer, before)
