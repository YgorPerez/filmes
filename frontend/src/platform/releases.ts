// The Lançamentos page (#641): the engine's `releases` (#640) for the
// logged-in Dono, her Nota prevista on the Catálogo's films, and Today, so
// the page splits what is in cinemas from what is coming. With the filters
// of the address (#1543), and the services Onde assistir offers: the
// Galeria's row (her Casa's, or the most common of Brazil). Server only.

import {
  releases,
  requestToday,
  TMDB_GENRES,
  type Engine,
  type Release,
} from '@filmes/engine'
import {
  releasesRequestOf,
  type ReleasesSearch,
} from '#/content/releases-address'
import { appEngine, logEngineError } from './engine'
import { galleryServiceRow, type GalleryService } from './gallery-services'

export type ReleasesPage = {
  /** `YYYY-MM-DD`: a release on it or before is in cinemas. */
  readonly today: string
  readonly items: ReadonlyArray<Release>
  readonly warnings: ReadonlyArray<string>
  /** The genres of the window, the Gênero filter's choices. */
  readonly genres: ReadonlyArray<string>
  /** With a filter only the Catálogo's films have: how many outside it
   * dropped out. */
  readonly outside?: number
  /** The services Onde assistir offers. */
  readonly services: ReadonlyArray<GalleryService>
}

const KNOWN_GENRES = new Set(Object.values(TMDB_GENRES))

/** The page, or null when the engine refused it (the log says why). A
 * genre of the address outside TMDB's is dropped, as a broken link. */
export async function releasesPage(
  engine: Engine,
  viewer: string,
  search: ReleasesSearch,
): Promise<ReleasesPage | null> {
  const request = releasesRequestOf(search)
  const genres = request.genres?.filter((genre) => KNOWN_GENRES.has(genre))
  const [today, listed, services] = await Promise.all([
    engine.run(requestToday),
    engine.run(
      releases({
        viewer,
        ...request,
        ...(genres !== undefined && { genres }),
      }),
      { owner: viewer },
    ),
    galleryServiceRow(engine, viewer),
  ])
  if (listed.exitCode !== 0) {
    logEngineError(listed)
    return null
  }
  // Today never fails: it only reads `FILMES_HOJE` or the clock.
  return {
    today: today.exitCode === 0 ? today.output : '',
    ...listed.output,
    services,
  }
}

export const appReleases = (viewer: string, search: ReleasesSearch) =>
  releasesPage(appEngine(), viewer, search)
