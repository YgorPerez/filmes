// The Resenhas tab of Amigos (#1680, map #1676): the public entries of the
// Diário with a Resenha, from anyone whose Perfil she sees (`publicReviews`,
// #1679), "Populares da semana" first. Each comes as a Feed card, with the
// poster of its film, the Catálogo's Portuguese title and its Curtidas and
// comments, so the tab looks like the Feed. Server only.

import {
  publicReviews,
  PUBLIC_REVIEWS_PAGE_SIZE,
  type Engine,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import type { FeedCard } from './feed'
import { cardsById } from './session-link'

/** An entry with a Resenha as the Feed shows an entry, and whether it is
 * among "Populares da semana". */
export type ReviewCard = Extract<FeedCard, { kind: 'diary' }> & {
  popular: boolean
}

export type ReviewsScreenPage = {
  items: readonly ReviewCard[]
  /** The `cursor` of the next page; null on the last. */
  next: string | null
}

/** A page of the Resenhas `viewer` sees after `cursor`; null when the
 * engine cannot run. */
export async function reviewsPage(
  engine: Engine,
  viewer: string,
  cursor?: string,
  limit = PUBLIC_REVIEWS_PAGE_SIZE,
): Promise<ReviewsScreenPage | null> {
  const page = await engine.run(
    publicReviews({ viewer, limit, ...(cursor !== undefined && { cursor }) }),
  )
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const cards = await cardsById(
    engine,
    page.output.items.map((item) => item.entry.film),
  )
  return {
    next: page.output.next,
    items: page.output.items.map((item): ReviewCard => {
      const card = cards.get(item.entry.film)
      return {
        kind: 'diary',
        at: item.at,
        person: item.person,
        entry: { ...item.entry, title: card?.title ?? item.entry.title },
        poster: card?.poster ?? null,
        counts: { hearts: item.hearts, comments: item.comments },
        popular: item.popular,
      }
    }),
  }
}

/** The Resenhas for the app. */
export const appReviewsPage = (viewer: string, cursor?: string) =>
  reviewsPage(appEngine(), viewer, cursor)
