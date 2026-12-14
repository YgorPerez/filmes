import type { RateInput, LinkSeenCheckInput } from '#/content/taste-inputs'
import { within } from './form-fields'

// What the rating screen's "Pronto" posts (`POST /notas/enviar`) and what it
// hears back in its query: `?feito=<how many>` or `?erro=<refusal>`. Shared
// by the page and the server (`platform/ratings.ts`), so nothing here
// imports the engine.

/** A Nota the Dono gave on the screen: 1 to 10, as in the Cartaz's Já vi. */
export type GivenRating = { film: string; rating: number }

/** The field of a film's Nota: `nota.<tt…>`. */
export const ratingField = (film: string) => `nota.${film}`

const FIELD = /^nota\.(tt\d+)$/
const RATING = /^(?:[1-9]|10)$/

/** One Nota per film, or null when there is none, or a field holds what the
 * screen never sends. */
export function parseRatings(form: RateInput): GivenRating[] | null {
  const ratings: GivenRating[] = []
  for (const [name, values] of Object.entries(form.ratings)) {
    for (const value of values) {
      const film = FIELD.exec(name)?.[1]
      const rating = value.trim()
      if (film === undefined || !RATING.test(rating)) return null
      ratings.push({ film, rating: Number(rating) })
    }
  }
  return ratings.length === 0 ? null : ratings
}

/** Why not, in `?erro=`. */
const RATING_REFUSALS = [
  // A field is missing or holds what the screen does not send.
  'pedido',
  // A film is not in the Catálogo.
  'alvo',
  // The engine cannot run here, or failed in a way that passes: the reason
  // is in the log.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258): the reason is
  // in the log.
  'falha',
] as const
export type RatingRefusal = (typeof RATING_REFUSALS)[number]

export const isRatingRefusal = within(RATING_REFUSALS)

/** How many Notas were written, from `?feito=`. */
export const writtenCount = (value: unknown): number | undefined => {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^\d{1,4}$/.test(text)
    ? Number(text)
    : undefined
}

// What the Quem já viu? grid posts (#543): each marked film as `filme`
// with its Nota in `nota-<id>`, and a marked saga's films as
// `saga-filme`. A single film goes with its Nota only (#1542); a saga is
// marked whole, its Nota optional (#1491). Shared by the grid and the
// server, so nothing here imports the engine.

/** The field of a marked saga's film. */
export const SAGA_FILM_FIELD = 'saga-filme'

/** A Nota of 1 to 10, or undefined. */
const ratingOf = (value: unknown): number | undefined => {
  if (typeof value !== 'string' || !/^(?:[1-9]|10)$/.test(value))
    return undefined
  return Number(value)
}

/** The films to record: each single film with its Nota (one without is
 * dropped), then each saga film, with the Nota it was given, if any. */
export function seenCheckFilms(
  form: LinkSeenCheckInput,
): { film: string; rating?: number }[] {
  const single = form.films.flatMap((film) => {
    const rating = ratingOf(form.ratings[`nota-${film}`]?.[0])
    return rating === undefined ? [] : [{ film, rating }]
  })
  const taken = new Set(single.map((f) => f.film))
  const sagas = form.sagaFilms
    .filter((film) => !taken.has(film))
    .map((film) => {
      const rating = ratingOf(form.ratings[`nota-${film}`]?.[0])
      return rating === undefined ? { film } : { film, rating }
    })
  return [...single, ...sagas]
}
