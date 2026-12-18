import {
  releases,
  requestToday,
  TMDB_GENRES,
  type Engine,
  type Release,
} from '@filmes/engine'
import {
  releasesHref,
  releasesRequestOf,
  visitorReleasesSearch,
  type ReleasesSearch,
} from '#/content/paths'
import { appEngine, logEngineError } from './engine'
import { visitorCache } from './open-page'
import { galleryServiceRow, type GalleryService } from './people'

// The Lançamentos page (#641): the engine's `releases` (#640) for the logged-in Dono, her Nota prevista on the
// Catálogo's films, and Today, so the page splits what is in cinemas from what is coming. With the filters of the
// address (#1543), and the services Onde assistir offers: the Galeria's row (her Casa's, or the most common of
// Brazil). Server only.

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
 * genre of the address outside TMDB's is dropped, as a broken link. With no
 * viewer, as a visitor reads it (#2062): the Catálogo's part alone, with no
 * Nota prevista and no Casa's services. */
async function releasesPage(
  engine: Engine,
  viewer: string | null,
  search: ReleasesSearch,
): Promise<ReleasesPage | null> {
  const asked = viewer === null ? visitorReleasesSearch(search) : search
  const request = releasesRequestOf(asked)
  const genres = request.genres?.filter((genre) => KNOWN_GENRES.has(genre))
  const [today, listed, services] = await Promise.all([
    engine.run(requestToday),
    engine.run(
      releases({
        ...(viewer !== null && { viewer }),
        ...request,
        ...(genres !== undefined && { genres }),
      }),
      viewer === null ? {} : { owner: viewer },
    ),
    viewer === null ? [] : galleryServiceRow(engine, viewer),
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

/** The Lançamentos as visitors read them, kept 10 minutes (#2062). */
const visitorReleases = visitorCache<ReleasesPage | null>()

/** The Lançamentos for the app as a visitor reads them (#2062): the same for
 * every visitor, so they are kept by the query. */
export function appVisitorReleases(search: ReleasesSearch) {
  const asked = visitorReleasesSearch(search)
  return visitorReleases.read(releasesHref(asked), () =>
    releasesPage(appEngine(), null, asked),
  )
}
