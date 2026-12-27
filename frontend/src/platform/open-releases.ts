import { Effect } from 'effect'
import {
  calendarRequest,
  calendarSearch,
} from '@filmes/finder/episode-calendar'
import {
  Environment,
  episodeCalendar,
  type ReleasesRequest,
  releases,
  releaseTitleKind,
  requestToday,
  RELEASE_GENRES,
  type ClassIndRating,
  type Engine,
  type ErrorOutput,
  type Release,
} from '@filmes/engine'
import {
  releasesHref,
  releasesRequestOf,
  visitorReleasesSearch,
  type ReleasesSearch,
} from '#/content/paths'
import { visitorCache } from './open-page'
import {
  galleryServiceRow,
  markedCover,
  posterMarks,
  type GalleryFilm,
  type GalleryService,
} from './people'

// The Lançamentos page (#641): the engine's `releases` (#640) for the logged-in Dono, her Nota prevista on the
// Catálogo's titles, and Today, so the page splits what has opened from what is coming. With the filters of the
// address (#1543), and the services Onde assistir offers: the Galeria's row (her Casa's, or the most common of
// Brazil). Server only.
//
// The caller gives the engine and its log (`content/gallery.ts`), so this module adds no importer to `engine.ts`.

/** Where a refusal of the engine goes. */
type Log = (outcome: { readonly output: ErrorOutput }) => void

// Configuration alone decides which controls exist. A failed refresh can
// still serve the last schedule, even when the source circuit is open.
const animeConfigured = Effect.map(
  Environment,
  (env) => !!env.animeClients.simkl,
)

export const releaseList = (request: ReleasesRequest) =>
  Effect.gen(function* () {
    const listed = yield* releases(request)
    return { ...listed, animeCalendar: yield* animeConfigured }
  })

export const releaseCalendar = (
  search: ReleasesSearch,
  zone: string,
  viewer?: string,
) =>
  Effect.gen(function* () {
    const animeCalendar = yield* animeConfigured
    const asked = calendarSearch(search, animeCalendar)
    const page = yield* episodeCalendar(calendarRequest(asked, zone, viewer))
    return { ...page, animeCalendar }
  })

export type ReleasesPage = {
  readonly animeCalendar?: boolean
  /** `YYYY-MM-DD`: a release on it or before has opened. */
  readonly today: string
  readonly items: ReadonlyArray<Release & { film?: GalleryFilm }>
  readonly warnings: ReadonlyArray<string>
  /** The genres of the window, the Gênero filter's choices. */
  readonly genres: ReadonlyArray<string>
  /** With a filter only the Catálogo's films have: how many outside it
   * dropped out. */
  readonly outside?: number
  /** The services Onde assistir offers. */
  readonly services: ReadonlyArray<GalleryService>
}

const KNOWN_GENRES = new Set(RELEASE_GENRES)

/** Shape the covers once, keeping each film stable across grid interactions. */
async function releaseCovers(
  engine: Engine,
  viewer: string | null,
  items: readonly Release[],
): Promise<ReleasesPage['items']> {
  const ids = items.flatMap((item) => item.filmId ?? [])
  const marks =
    viewer && ids.length ? await posterMarks(engine, viewer, ids) : null
  return items.map((item) =>
    item.filmId
      ? {
          ...item,
          film: markedCover(
            {
              ...item,
              id: item.filmId,
              kind: releaseTitleKind(item.kind),
            },
            marks?.[item.filmId],
          ),
        }
      : item,
  )
}

/** The page, or null when the engine refused it (the log says why). A
 * genre of the address outside TMDB's is dropped, as a broken link. With no
 * viewer, as a visitor reads it (#2062): the Catálogo's part alone, with no
 * Nota prevista and no Casa's services. */
async function releasesPage(
  engine: Engine,
  log: Log,
  viewer: string | null,
  search: ReleasesSearch,
  maxAgeRating?: ClassIndRating | null,
): Promise<ReleasesPage | null> {
  const asked = viewer === null ? visitorReleasesSearch(search) : search
  const request = releasesRequestOf(asked)
  const genres = request.genres?.filter((genre) => KNOWN_GENRES.has(genre))
  const [today, listed, services] = await Promise.all([
    engine.run(requestToday),
    engine.run(
      releaseList({
        ...(viewer !== null && { viewer }),
        ...request,
        ...(genres !== undefined && { genres }),
        ...(maxAgeRating && { maxAgeRating }),
      }),
      viewer === null ? {} : { owner: viewer },
    ),
    viewer === null ? [] : galleryServiceRow(engine, viewer),
  ])
  if (listed.exitCode !== 0) {
    log(listed)
    return null
  }
  // Today never fails: it only reads `FILMES_HOJE` or the clock.
  return {
    today: today.exitCode === 0 ? today.output : '',
    ...listed.output,
    items: await releaseCovers(engine, viewer, listed.output.items),
    services,
  }
}

/** The Lançamentos as visitors read them, kept 10 minutes (#2062). */
const visitorReleases = visitorCache<ReleasesPage | null>()

/** The Lançamentos for `viewer`, or as a visitor reads them with none
 * (#2062): the same for every visitor, so they are kept by the query. */
export function readReleasesPage(
  engine: Engine,
  log: Log,
  viewer: string | null,
  search: ReleasesSearch,
  maxAgeRating?: ClassIndRating | null,
): Promise<ReleasesPage | null> {
  if (viewer !== null)
    return releasesPage(engine, log, viewer, search, maxAgeRating)
  const asked = visitorReleasesSearch(search)
  return visitorReleases.read(releasesHref(asked), () =>
    releasesPage(engine, log, null, asked),
  )
}
