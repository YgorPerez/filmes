import {
  favoriteChoices,
  filmCovers,
  type Engine,
  type FavoriteJson,
  type Outcome,
} from '@filmes/engine'
import type { FavoriteAsk, FavoriteChoicesPage } from '@filmes/finder/favorites'
import { appEngine } from './engine'
import { logEngineError } from './engine-log'

/** A Favorito as the Perfil and Meu gosto show it: the title and its
 * poster, null where TMDB has none. */
export type ProfileFavorite = FavoriteJson & { readonly poster: string | null }

/** Favoritos with their posters; without them when TMDB fails. */
export async function withPosters(
  engine: Engine,
  favorites: readonly FavoriteJson[],
): Promise<ProfileFavorite[]> {
  if (favorites.length === 0) return []
  const covers = await engine.run(
    filmCovers({ films: favorites.map((f) => f.film) }),
  )
  const posters = covers.exitCode === 0 ? covers.output : {}
  return favorites.map((f) => ({ ...f, poster: posters[f.film] ?? null }))
}

/** The longest name looked for. */
const QUERY_MAX = 120

/** What a client asks a page by (#3197); null when it cannot be one. */
export function favoriteAsk({
  query,
  after,
}: Record<string, unknown>): FavoriteAsk | null {
  if (query !== undefined && typeof query !== 'string') return null
  if (after !== undefined && typeof after !== 'string') return null
  const name = query?.trim()
  if (name !== undefined && name.length > QUERY_MAX) return null
  return { ...(name && { query: name }), ...(after && { after }) }
}

/** A page of what `person` may pick as a Favorito, each with its poster
 * (#3197): the site, the phone and the TV show the same. */
export async function favoriteTitles(
  engine: Engine,
  person: string,
  ask: FavoriteAsk,
  options?: Parameters<Engine['run']>[1],
): Promise<Outcome<FavoriteChoicesPage>> {
  const page = await engine.run(favoriteChoices({ person, ...ask }), options)
  if (page.exitCode !== 0) return page
  const titles = await withPosters(engine, page.output.titles)
  return { exitCode: 0, output: { ...page.output, titles } }
}

/** The page for the site, as the logged-in Dono; it throws when there is
 * none, and the screen offers to try again. */
export async function appFavoriteTitles(
  { person, ...asked }: { person: string } & FavoriteAsk,
  owner: string,
) {
  const ask = favoriteAsk(asked)
  if (!ask) throw new Error('title search required')
  const page = await favoriteTitles(appEngine(), person, ask, { owner })
  if (page.exitCode === 0) return page.output
  logEngineError(page)
  throw new Error('favorite titles unavailable')
}
