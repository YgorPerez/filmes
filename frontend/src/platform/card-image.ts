import { createHash } from 'node:crypto'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm?inline'
import encodeJpeg, { init as initJpeg } from '@jsquash/jpeg/encode'
import jpegWasm from '@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm?inline'
import { createElement, type FunctionComponent } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import tokens from '#/ui/ds/tokens.css?raw'
import { DefaultLinkCard } from '#/ui/ds/default-link-card'
import {
  cardVersion,
  DEFAULT_CARD,
  SITE,
  type CardImage,
} from '#/ui/link-preview'
import archivoCondensed800 from '../fonts/archivo-condensed-latin-800.ttf?inline'
import archivo500 from '../fonts/archivo-latin-500.ttf?inline'
import archivo650 from '../fonts/archivo-latin-650.ttf?inline'

// The drawn cards (#1994, map #1993, ADR 0015): a card is a React component in `ui/` that renders an SVG, and this
// module turns it into a picture on the server, a JPEG for a link preview or a PNG for the Retrospectiva (#628).
//
// No outside service and no native binary: the SVG becomes pixels in resvg's WebAssembly, with the site's own fonts
// in TTF, and the JPEG comes out of mozjpeg's WebAssembly (jSquash), so the Docker image stays as it is. The posters
// come from TMDB's image server, the only host it fetches from. The VPS has one vCPU: two requests for the same
// drawing share it, and a drawing worth keeping stays in memory (the last few dozen). A drawing that missed a poster
// is never kept, so the next request tries again. This module and its WebAssembly load on the first card only (each
// card route imports it inside its handler). Server only.

/** An image's bytes, or null when it did not come. */
export type FetchImage = (url: string) => Promise<Uint8Array | null>

/** Only TMDB's images, and nothing bigger than a poster. */
const TMDB_IMAGES = 'https://image.tmdb.org/t/p/'
const MAX_IMAGE_BYTES = 2_000_000

/** TMDB's image at `url`, within 5 s, or null. */
export const fetchTmdbImage: FetchImage = async (url) => {
  if (!url.startsWith(TMDB_IMAGES)) return null
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) })
    if (!response.ok) return null
    if (!response.headers.get('content-type')?.startsWith('image/')) return null
    const bytes = new Uint8Array(await response.arrayBuffer())
    return bytes.length > MAX_IMAGE_BYTES ? null : bytes
  } catch {
    return null
  }
}

/** A data URL's bytes (what `?inline` gives). */
const bytesOf = (dataUrl: string): Uint8Array =>
  Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) =>
    c.charCodeAt(0),
  )

let resvgReady: Promise<void> | undefined
const resvg = () => (resvgReady ??= initWasm(bytesOf(resvgWasm)))

let jpegReady: Promise<void> | undefined
const jpeg = () =>
  (jpegReady ??= WebAssembly.compile(
    bytesOf(jpegWasm) as Uint8Array<ArrayBuffer>,
  ).then((module) => initJpeg(module)))

let fonts: Uint8Array[] | undefined
const fontBuffers = () =>
  (fonts ??= [archivo500, archivo650, archivoCondensed800].map(bytesOf))

/** The room a card is drawn in: the light foyer (the Retrospectiva) or the
 * room with the lights down (the link previews). */
export type CardTheme = 'light' | 'dark'

/** Each theme's colours, by token: the light ones are the first value of
 * each `--color-*` in `tokens.css`, the dark ones its `theme-dark` block,
 * over the light (the logo's keep their light values). */
const COLOURS: Readonly<Record<CardTheme, ReadonlyMap<string, string>>> =
  (() => {
    const read = (css: string, into: Map<string, string>, first: boolean) => {
      for (const [, name, value] of css.matchAll(
        /--color-([\w-]+):\s*([^;]+);/g,
      ))
        if (name && value && !(first && into.has(name)))
          into.set(name, value.trim())
      return into
    }
    const light = read(tokens, new Map(), true)
    const start = tokens.indexOf('@variant theme-dark {')
    const dark = read(
      tokens.slice(start, tokens.indexOf('}', start)),
      new Map(light),
      false,
    )
    return { light, dark }
  })()

/** The card's `var(--color-*)` with the colours written in: resvg reads no
 * CSS variable. */
const withColours = (svg: string, theme: CardTheme) =>
  svg.replaceAll(
    /var\(--color-([\w-]+)\)/g,
    (whole, name: string) => COLOURS[theme].get(name) ?? whole,
  )

/** A part of a light card with the lights down, as the page's wall of
 * posters: an `<svg>` inside it, with no other in it. */
const DARK_PART = /<svg [^>]*data-theme="dark"[^>]*>.*?<\/svg>/gs

/** A card component, rendered: the SVG with the theme's colours in. */
export const cardSvg = <Props extends object>(
  card: FunctionComponent<Props>,
  props: Props,
  theme: CardTheme = 'dark',
) =>
  withColours(
    renderToStaticMarkup(createElement(card, props)).replaceAll(
      DARK_PART,
      (part) => withColours(part, 'dark'),
    ),
    theme,
  )

export type ImageType = 'png' | 'jpeg'

/** A JPEG at about q84: under ~300 KB at 1200×630, light enough for the
 * large preview of WhatsApp. */
const JPEG_QUALITY = 84

export interface Drawing {
  readonly bytes: Uint8Array<ArrayBuffer>
  /** Every image came: a drawing without one is never kept. */
  readonly whole: boolean
}

async function draw(
  svg: string,
  type: ImageType,
  fetchImage: FetchImage,
  width?: number,
): Promise<Drawing> {
  await resvg()
  const renderer = new Resvg(svg, {
    ...(width && { fitTo: { mode: 'width', value: width } }),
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
      const whole = images.every(Boolean)
      if (type === 'png')
        return { bytes: new Uint8Array(rendered.asPng()), whole }
      await jpeg()
      const encoded = await encodeJpeg(
        {
          data: new Uint8ClampedArray(rendered.pixels),
          width: rendered.width,
          height: rendered.height,
          colorSpace: 'srgb',
        },
        { quality: JPEG_QUALITY },
      )
      return { bytes: new Uint8Array(encoded), whole }
    } finally {
      rendered.free()
    }
  } finally {
    renderer.free()
  }
}

/** The kept drawings, newest last; a few dozen images of a few hundred KB. */
const KEPT = 32
const kept = new Map<string, Promise<Drawing>>()
/** The drawings under way, kept or not, so two requests share one. */
const drawing = new Map<string, Promise<Drawing>>()

/** The drawing of `svg` as `type`: the kept one, the one under way, or a
 * new one, kept when `keep` and every image came. */
export function drawCard(
  svg: string,
  {
    type,
    keep,
    fetchImage = fetchTmdbImage,
    width,
  }: {
    type: ImageType
    keep: boolean
    fetchImage?: FetchImage
    /** Scales the drawing to this many pixels wide (an Avatar's PNG). */
    width?: number
  },
): Promise<Drawing> {
  const key = `${type}:${width ?? ''}:${createHash('sha256').update(svg).digest('base64url')}`
  const found = kept.get(key) ?? drawing.get(key)
  if (found) return found
  const drawn = draw(svg, type, fetchImage, width)
  drawing.set(key, drawn)
  drawn.then(
    (done) => {
      drawing.delete(key)
      if (!keep || !done.whole) return
      kept.set(key, drawn)
      if (kept.size > KEPT) kept.delete(kept.keys().next().value as string)
    },
    () => drawing.delete(key),
  )
  return drawn
}

/** How long a card is good for: a day when its `v` is the current one, a
 * minute when it is stale or missing (the page is older than the card),
 * or when a poster did not come. */
const LONG = 'max-age=86400'
const SHORT = 'max-age=60'

/** The response of a card route (`GET /cartao/...`): the card's JPEG,
 * drawn from what a visitor sees. `card` is what its page's `head` put in
 * `og:image` (`ui/link-preview.ts`): a request whose `v` is its hash gets
 * the drawing kept and cached for a day; any other `v` gets the current
 * drawing, cached for a minute and not kept. A `personal` card (the Link
 * da Sessão's, whose address carries a key) is `private`: a shared cache
 * never keeps it past the Session. */
export async function cardResponse<Props extends object>(
  request: Request,
  {
    card,
    component,
    props,
    fetchImage,
    personal = false,
  }: {
    readonly card: CardImage
    readonly component: FunctionComponent<Props>
    readonly props: Props
    readonly fetchImage?: FetchImage
    readonly personal?: boolean
  },
): Promise<Response> {
  const current =
    new URL(request.url).searchParams.get('v') === cardVersion(card.shows)
  const svg = cardSvg(component, props)
  try {
    const { bytes, whole } = await drawCard(svg, {
      type: 'jpeg',
      keep: current,
      ...(fetchImage && { fetchImage }),
    })
    return new Response(bytes, {
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': `${personal ? 'private' : 'public'}, ${current && whole ? LONG : SHORT}`,
        'X-Robots-Tag': 'noindex',
      },
    })
  } catch (error) {
    console.error('card: drawing failed', error)
    return new Response(null, {
      status: 503,
      headers: { 'Cache-Control': 'no-store' },
    })
  }
}

/** The default card's response, for a card route whose item a visitor does
 * not see or that does not exist (#1999). */
export const defaultCardResponse = (request: Request): Promise<Response> =>
  cardResponse(request, {
    card: DEFAULT_CARD,
    component: DefaultLinkCard,
    props: { name: SITE.name, tagline: DEFAULT_CARD.shows.tagline },
  })
