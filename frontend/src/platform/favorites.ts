import { filmCovers, type Engine, type FavoriteJson } from '@filmes/engine'

/** A Favorito as the Perfil and Meu gosto show it: the film and its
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
