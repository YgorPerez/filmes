// The Retrospectiva's share image (#628, map #586): `GET
// /u/<handle>/retrospectiva/<ano>/imagem.png` draws her public Retrospectiva
// (the same `publicYearInReview` the page reads, as the visitor sees it)
// with `YearInReviewCard` and gives it as a PNG, `?formato=story` at
// 1080×1920 and otherwise at 1200×630, the link's preview. A Perfil the
// visitor may not see, or a year not offered, is the page's 404.
//
// No outside service: the SVG becomes a PNG here, in resvg's WebAssembly,
// with the site's own fonts in TTF, and the posters come from TMDB's image
// server, the only host it fetches from. The VPS has one vCPU, so each
// image is kept in memory by what it shows (the format, her story and the
// posters, hashed): the same Retrospectiva is drawn once, a new Nota or
// Assistida draws it again, and two requests at once share one drawing.
// This module and the WebAssembly in it load on the first image only.
// Server only.

import { createHash } from 'node:crypto'
import type { Engine } from '@filmes/engine'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm?inline'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import tokens from '#/ui/ds/tokens.css?raw'
import { YearInReviewCard } from '#/ui/year-in-review-card'
import { cardFilms, type CardFormat } from '#/ui/year-in-review-card-films'
import archivoCondensed800 from '../fonts/archivo-condensed-latin-800.ttf?inline'
import archivo500 from '../fonts/archivo-latin-500.ttf?inline'
import archivo650 from '../fonts/archivo-latin-650.ttf?inline'
import { currentOwner } from './auth'
import { appEngine } from './engine'
import { publicYearInReviewPage } from './public-stats'
import { serverEnv } from './server-env'

/** A poster's bytes, or null when it did not come. */
export type FetchImage = (url: string) => Promise<Uint8Array | null>

/** Only TMDB's images, and nothing bigger than a poster. */
const TMDB_IMAGES = 'https://image.tmdb.org/t/p/'
const MAX_POSTER_BYTES = 2_000_000

/** TMDB's poster at `url`, within 5 s, or null. */
export const fetchTmdbImage: FetchImage = async (url) => {
  if (!url.startsWith(TMDB_IMAGES)) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    if (!response.headers.get('content-type')?.startsWith('image/')) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    return bytes.length > MAX_POSTER_BYTES ? null : bytes
  } catch {
    return null
  }
}

/** A data URL's bytes (what `?inline` gives). */
const bytesOf = (dataUrl: string): Uint8Array =>
  Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) =>
    c.charCodeAt(0),
  )

let ready: Promise<void> | undefined
const resvg = () => (ready ??= initWasm(bytesOf(resvgWasm)))

let fonts: Uint8Array[] | undefined
const fontBuffers = () =>
  (fonts ??= [archivo500, archivo650, archivoCondensed800].map(bytesOf))

/** The light theme's colours, by token: the first value of each
 * `--color-*` in `tokens.css`, which is the light one. */
const COLOURS: ReadonlyMap<string, string> = (() => {
  const colours = new Map<string, string>()
  for (const [, name, value] of tokens.matchAll(
    /--color-([\w-]+):\s*([^;]+);/g,
  ))
    if (name && value && !colours.has(name)) colours.set(name, value.trim())
  return colours
})()

/** The card's `var(--color-*)` with the colours written in: resvg reads no
 * CSS variable. */
const withColours = (svg: string) =>
  svg.replaceAll(
    /var\(--color-([\w-]+)\)/g,
    (whole, name: string) => COLOURS.get(name) ?? whole,
  )

/** TMDB's poster at a size for the card (the engine's covers are w185). */
const posterAt = (url: string | null, format: CardFormat) =>
  url?.replace('/w185/', format === 'story' ? '/w342/' : '/w500/') ?? null

/** The drawn images, newest last; a few dozen PNGs of a few hundred KB. */
const KEPT = 32
const drawn = new Map<string, Promise<Uint8Array<ArrayBuffer>>>()

interface Drawing {
  readonly png: Uint8Array<ArrayBuffer>
  /** Every poster came: a drawing without one is not kept. */
  readonly whole: boolean
}

const keep = (key: string, drawing: Promise<Drawing>) => {
  const image = drawing.then((done) => done.png)
  drawn.set(key, image)
  if (drawn.size > KEPT) drawn.delete(drawn.keys().next().value as string)
  // A failed or partial drawing is not kept: the next request tries again.
  drawing.then(
    (done) => done.whole || drawn.delete(key),
    () => drawn.delete(key),
  )
  return image
}

async function draw(svg: string, fetchImage: FetchImage): Promise<Drawing> {
  await resvg()
  const renderer = new Resvg(withColours(svg), {
    font: {
      fontBuffers: fontBuffers(),
      loadSystemFonts: false,
      defaultFontFamily: 'Archivo',
    },
  })
  try {
    const hrefs: string[] = renderer.imagesToResolve()
    const images = await Promise.all(hrefs.map((href) => fetchImage(href)))
    hrefs.forEach((href, i) => {
      const image = images[i]
      if (image) renderer.resolveImage(href, image)
    })
    const rendered = renderer.render()
    try {
      return {
        png: new Uint8Array(rendered.asPng()),
        whole: images.every(Boolean),
      }
    } finally {
      rendered.free()
    }
  } finally {
    renderer.free()
  }
}

export interface ImageRequest {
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
  const svg = renderToStaticMarkup(
    createElement(YearInReviewCard, {
      review,
      format: request.format,
      posters,
      address,
    }),
  )
  const key = createHash('sha256').update(svg).digest('base64url')
  return drawn.get(key) ?? keep(key, draw(svg, fetchImage))
}

/** The response of `GET .../imagem.png`. */
export async function yearInReviewImageResponse(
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
    fetchTmdbImage,
  )
}
