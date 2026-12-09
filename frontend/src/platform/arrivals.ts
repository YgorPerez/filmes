// The Chegou page (#1176, map #1173): what arrived on the Serviços of the
// Dono's Casas (`householdArrivals`), each film with its poster. The engine
// reads only what the daily check recorded and shows only her own Casas.
// Server only.

import {
  filmCovers,
  householdArrivals,
  type ArrivalItem,
  type ArrivalsPage,
  type Engine,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

/** An arrival with the poster of its film; none where TMDB has none. */
export type ArrivalCard = ArrivalItem & { poster: string | null }

export type ArrivalsScreenPage = Omit<ArrivalsPage, 'items'> & {
  items: readonly ArrivalCard[]
}

/** A page of `owner`'s arrivals after `before`; null when the engine
 * cannot run. */
export async function arrivalsPage(
  engine: Engine,
  owner: string,
  before?: string,
): Promise<ArrivalsScreenPage | null> {
  const page = await engine.run(
    householdArrivals(before === undefined ? {} : { before }),
    { owner },
  )
  if (page.exitCode !== 0) {
    logEngineError(page)
    return null
  }
  const films = [...new Set(page.output.items.map((item) => item.film))]
  const covers =
    films.length === 0 ? null : await engine.run(filmCovers({ films }))
  const posters = covers?.exitCode === 0 ? covers.output : {}
  return {
    ...page.output,
    items: page.output.items.map((item) => ({
      ...item,
      poster: posters[item.film] ?? null,
    })),
  }
}

/** The Chegou page for the app. */
export const appArrivalsPage = (owner: string, before?: string) =>
  arrivalsPage(appEngine(), owner, before)
