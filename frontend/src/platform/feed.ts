// The Feed page (#599, map #459): what the Pessoas she follows wrote in the
// Diário and the Listas they made or changed (`feed`, #598), each with the
// poster of its film (of a Lista, the first one's). The engine already
// passed every item through the Visibilidade. Server only.

import {
  feed,
  FEED_PAGE_SIZE,
  type Engine,
  type FeedItem,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import { cardsById } from './session-link'

/** An item with the poster of its film, and the Catálogo's Portuguese
 * title when it has one. */
export type FeedCard = FeedItem & { poster: string | null }

export type FeedScreenPage = {
  items: readonly FeedCard[]
  /** The `before` of the next page; null on the last. */
  next: string | null
}

const filmOf = (item: FeedItem) =>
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
  const films = page.output.items.flatMap((item) => filmOf(item) ?? [])
  const cards = await cardsById(engine, films)
  return {
    next: page.output.next,
    items: page.output.items.map((item): FeedCard => {
      const film = filmOf(item)
      const card = film === undefined ? undefined : cards.get(film)
      const poster = card?.poster ?? null
      if (item.kind === 'list') return { ...item, poster }
      return {
        ...item,
        entry: { ...item.entry, title: card?.title ?? item.entry.title },
        poster,
      }
    }),
  }
}

/** The Feed for the app. */
export const appFeedPage = (viewer: string, before?: string) =>
  feedPage(appEngine(), viewer, before)
