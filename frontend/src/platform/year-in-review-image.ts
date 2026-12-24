import type { StatsKind } from '@filmes/engine'
import { searchKind } from '#/content/stats-search'
import {
  cardTitles,
  YearInReviewCard,
  type CardFormat,
} from '#/ui/year-in-review-card'
import { appEngine } from './engine'
import { yearInReviewImagePage } from './stats'
import { currentOwner } from './owners'
import type { FetchImage } from './card-image'
import { serverEnv } from './server-env'

// The Retrospectiva's share image (#628, map #586): `GET /u/<handle>/retrospectiva/<ano>/imagem.png` draws her public
// Retrospectiva (the same `publicYearInReview` the page reads, as the visitor sees it) with `YearInReviewCard` and
// gives it as a PNG, `?formato=story` at 1080×1920 and otherwise at 1200×630, the link's preview. It tells the kind of
// the page, with its word (`?tipo=series`, #3324), and everything without one. A Perfil the visitor may not see, or a
// year not offered, is the page's 404.
//
// The drawing is the link cards' (`card-image.ts`, #1994): the SVG becomes a PNG in resvg's WebAssembly, the posters
// come from TMDB only, and each image is kept in memory by what it shows (the format, the kind, her story and the posters): the
// same Retrospectiva is drawn once, a new Nota or Assistida draws it again, and two requests at once share one
// drawing. The renderer and its WebAssembly load on the first image only. Server only.

/** TMDB's poster at the size of the wall (the engine's covers are w185). */
const posterAt = (url: string) => url.replace('/w185/', '/w342/')

interface ImageRequest {
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, null for nobody. */
  readonly viewer: string | null
  readonly year: number
  /** What it tells of the year. */
  readonly kind: StatsKind
  readonly format: CardFormat
  /** Where the site is (`https://...`), for the address on the card. */
  readonly origin: string | null
  /** The path of her Retrospectiva, written on the card. */
  readonly path: string
}

/** Her Retrospectiva as a PNG; `'unknown'` where the page is the 404, null
 * when the engine cannot run (logged). */
async function yearInReviewImage(
  request: ImageRequest,
  fetchImage: FetchImage,
): Promise<Uint8Array<ArrayBuffer> | 'unknown' | null> {
  const page = await yearInReviewImagePage(
    appEngine(),
    request.handle,
    request.viewer,
    request.year,
    request.kind,
  )
  if (page === null || page === 'unknown') return page
  const { review, values, covers } = page
  const posters = Object.fromEntries(
    cardTitles(review.highlights, request.format).flatMap(({ filmId }) => {
      const cover = covers[filmId]
      return cover ? [[filmId, posterAt(cover)]] : []
    }),
  )
  const address = `${(request.origin ?? '').replace(/^https?:\/\//, '')}${request.path}`
  const { cardSvg, drawCard } = await import('./card-image')
  const svg = cardSvg(
    YearInReviewCard,
    {
      name: review.name,
      year: review.year,
      kind: request.kind,
      values,
      highlights: review.highlights,
      wall: page.wall.map(posterAt),
      format: request.format,
      posters,
      address,
    },
    'light',
  )
  const { bytes } = await drawCard(svg, { type: 'png', keep: true, fetchImage })
  return bytes
}

/** The response of `GET .../imagem.png`. */
async function yearInReviewImageResponse(
  request: ImageRequest,
  fetchImage: FetchImage,
): Promise<Response> {
  const image = await yearInReviewImage(request, fetchImage)
  const headers = { 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' }
  if (image === 'unknown') return new Response(null, { status: 404, headers })
  if (image === null) return new Response(null, { status: 503, headers })
  return new Response(image, {
    headers: {
      ...headers,
      'Content-Type': 'image/png',
      // A visitor's image is what anyone sees; her own may show more.
      'Cache-Control':
        request.viewer === null ? 'public, max-age=3600' : 'private, no-store',
    },
  })
}

/** The app's image: the logged-in Pessoa as the visitor, the process's
 * engine and TMDB. */
export const serveYearInReviewImage = async (
  request: Request,
  address: { handle: string; year: number; path: string },
) => {
  const owner = await currentOwner(request)
  const search = new URL(request.url).searchParams
  const format: CardFormat = search.get('formato') === 'story' ? 'story' : 'og'
  return yearInReviewImageResponse(
    {
      ...address,
      viewer: owner?.person ?? null,
      kind: searchKind(search.get('tipo')),
      format,
      origin: serverEnv().APP_ORIGIN ?? null,
    },
    (await import('./card-image')).fetchTmdbImage,
  )
}
