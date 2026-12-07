// The posters of the films a Catálogo search found (#924), for the small
// cover of each result row. Server only.

import { filmCovers, type Engine } from '@filmes/engine'
import { appEngine } from './engine'

/** The posters of `films` by id; none where TMDB has none or fails. */
const searchCovers = async (
  run: Engine['run'],
  films: readonly string[],
): Promise<Readonly<Record<string, string | null>>> => {
  const covers = await run(filmCovers({ films }))
  return covers.exitCode === 0 ? covers.output : {}
}

/** `searchCovers` on the app's engine. */
export const appSearchCovers = (films: readonly string[]) =>
  searchCovers(appEngine().run, films)
