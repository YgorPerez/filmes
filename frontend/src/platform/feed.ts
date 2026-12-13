// The Feed page (#599, map #459): what the Pessoas she follows wrote in the
// Diário and the Listas they made or changed (`feed`, #598), each with the
// poster of its film (of a Lista, the first one's) and its Curtidas and
// comments (#1039). The engine already
// passed every item through the Visibilidade. Server only.

import {
  feed,
  FEED_PAGE_SIZE,
  socialCounts,
  type Engine,
  type FeedItem,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import { cardsById } from './session-link'

/** An item's Curtidas and comments, as the viewer sees them. */
export type FeedCounts = { readonly hearts: number; readonly comments: number }

/** The items the Feed page shows: the Sessão picks (#1677) wait for the
 * screen of #1681. */
type ShownItem = Exclude<FeedItem, { kind: 'session' }>

/** An item with the poster of its film, the Catálogo's Portuguese title
 * when it has one, and its counts when they could be read. */
export type FeedCard = ShownItem & {
  poster: string | null
  counts?: FeedCounts
}

export type FeedScreenPage = {
  items: readonly FeedCard[]
  /** The `before` of the next page; null on the last. */
  next: string | null
}

const targetOf = (item: ShownItem) =>
  item.kind === 'diary' ? `diary:${item.entry.id}` : `list:${item.list.id}`

/** The counts of each item by target; none when the engine fails (logged),
 * the Feed showing without them. */
async function countsOf(
  engine: Engine,
  items: readonly ShownItem[],
  viewer: string,
): Promise<ReadonlyMap<string, FeedCounts>> {
  if (items.length === 0) return new Map()
  const outcome = await engine.run(
    socialCounts({ targets: items.map(targetOf), viewer }),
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

const filmOf = (item: ShownItem) =>
  item.kind === 'diary' ? item.entry.film : item.list.preview[0]?.film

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
  const items = page.output.items.filter(
    (item): item is ShownItem => item.kind !== 'session',
  )
  const films = items.flatMap((item) => filmOf(item) ?? [])
  const [cards, counts] = await Promise.all([
    cardsById(engine, films),
    countsOf(engine, items, viewer),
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
      return {
        ...item,
        entry: { ...item.entry, title: card?.title ?? item.entry.title },
        ...extra,
      }
    }),
  }
}

/** The Feed for the app. */
export const appFeedPage = (viewer: string, before?: string) =>
  feedPage(appEngine(), viewer, before)
