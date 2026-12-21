import type { Engine } from '@filmes/engine'
import { appEngine } from './engine'
import { publicYearInReviewPage } from './stats'
import { YearInReviewCard } from '#/ui/year-in-review-card'
import { cardFilms, type CardFormat } from '#/ui/film-declared'
import { currentOwner } from './owners'
import type { FetchImage } from './card-image'
import { serverEnv } from './server-env'

// The Retrospectiva's share image (#628, map #586): `GET /u/<handle>/retrospectiva/<ano>/imagem.png` draws her public
// Retrospectiva (the same `publicYearInReview` the page reads, as the visitor sees it) with `YearInReviewCard` and
// gives it as a PNG, `?formato=story` at 1080×1920 and otherwise at 1200×630, the link's preview. A Perfil the
// visitor may not see, or a year not offered, is the page's 404.
//
// The drawing is the link cards' (`card-image.ts`, #1994): the SVG becomes a PNG in resvg's WebAssembly, the posters
// come from TMDB only, and each image is kept in memory by what it shows (the format, her story and the posters): the
// same Retrospectiva is drawn once, a new Nota or Assistida draws it again, and two requests at once share one
// drawing. The renderer and its WebAssembly load on the first image only. Server only.

/** TMDB's poster at a size for the card (the engine's covers are w185). */
const posterAt = (url: string | null, format: CardFormat) =>
  url?.replace('/w185/', format === 'story' ? '/w342/' : '/w500/') ?? null

interface ImageRequest {
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, null for nobody. */
  readonly viewer: string | null
  readonly year: number
  readonly format: CardFormat
  /** Where the site is (`https://...`), for the address on the card. */
  readonly origin: string | null
  /** The path of her Retrospectiva, written on the card. */
  readonly path: string
}

/** Her Retrospectiva as a PNG; `'unknown'` where the page is the 404, null
 * when the engine cannot run (logged). */
async function yearInReviewImage(
  engine: Engine,
  request: ImageRequest,
  fetchImage: FetchImage,
): Promise<Uint8Array<ArrayBuffer> | 'unknown' | null> {
  const page = await publicYearInReviewPage(
    engine,
    request.handle,
    request.viewer,
    request.year,
  )
  if (page === null || page === 'unknown') return page
  const { review } = page
  const posters = Object.fromEntries(
    cardFilms(review, request.format).map((film) => [
      film.filmId,
      posterAt(page.covers[film.filmId] ?? null, request.format),
    ]),
  )
  const address = `${(request.origin ?? '').replace(/^https?:\/\//, '')}${request.path}`
  const { cardSvg, drawCard } = await import('./card-image')
  const svg = cardSvg(
    YearInReviewCard,
    { review, format: request.format, posters, address },
    'light',
  )
  const { bytes } = await drawCard(svg, { type: 'png', keep: true, fetchImage })
  return bytes
}

/** The response of `GET .../imagem.png`. */
async function yearInReviewImageResponse(
  engine: Engine,
  request: ImageRequest,
  fetchImage: FetchImage,
): Promise<Response> {
  const image = await yearInReviewImage(engine, request, fetchImage)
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
  const format: CardFormat =
    new URL(request.url).searchParams.get('formato') === 'story'
      ? 'story'
      : 'og'
  return yearInReviewImageResponse(
    appEngine(),
    {
      ...address,
      viewer: owner?.person ?? null,
      format,
      origin: serverEnv().APP_ORIGIN ?? null,
    },
    (await import('./card-image')).fetchTmdbImage,
  )
}
