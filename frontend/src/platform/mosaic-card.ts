import type { MosaicCardShows } from '#/ui/ds/mosaic-link-card'
import { mosaicFilms } from '#/ui/ds/mosaic-layout'

// The link preview of a page of posters (#2064, map #2059): Explorar now, Lançamentos next (#2065). A page gives its
// card's address, its words and the films it shows first, as a visitor reads them (ADR 0015); this module makes the
// preview `linkPreview` writes and the card route's JPEG (`ui/ds/mosaic-link-card.tsx`). Server only.

/** A preview: what `linkPreview` writes, and the card it draws. */
export interface MosaicPreview {
  readonly title: string
  readonly description: string
  /** The card route's path and what it draws (a `CardImage`). */
  readonly card: { readonly path: string; readonly shows: MosaicCardShows }
}

/** Bump when the drawing changes and its data does not. */
const REVISION = 2

/** A film the page shows: its id, title and poster (none or null without
 * one). */
type PageFilm = {
  readonly id: string
  readonly title: string
  readonly poster?: string | null
}

/** The preview of a page of posters: `title` and `description` for the
 * tags, `cardTitle` and `subtitle` on the card (the title without "no
 * Finder", which the card's brand says), over the first of `films`. */
export function mosaicPreview({
  path,
  title,
  description,
  cardTitle = title,
  subtitle,
  films,
}: {
  /** The card route's path, with the page's query if it has one. */
  readonly path: string
  readonly title: string
  readonly description: string
  readonly cardTitle?: string
  readonly subtitle: string
  readonly films: readonly PageFilm[]
}): MosaicPreview {
  return {
    title,
    description,
    card: {
      path,
      shows: {
        revision: REVISION,
        title: cardTitle,
        subtitle,
        films: mosaicFilms(
          films.map(({ id, title: name, poster }) => ({
            id,
            title: name,
            poster: poster ?? null,
          })),
        ),
        label: `${title}: ${description}`,
      },
    },
  }
}

/** The response of a mosaic's card route: its JPEG, or the default card
 * when the page could not be read (`preview` null) or shows no film. */
export async function mosaicCardResponse(
  request: Request,
  preview: MosaicPreview | null,
): Promise<Response> {
  const [{ cardResponse, defaultCardResponse }, { MosaicLinkCard }] =
    await Promise.all([
      import('./card-image'),
      import('#/ui/ds/mosaic-link-card'),
    ])
  if (preview === null || preview.card.shows.films.length === 0)
    return defaultCardResponse(request)
  return cardResponse(request, {
    card: preview.card,
    component: MosaicLinkCard,
    props: preview.card.shows,
  })
}
