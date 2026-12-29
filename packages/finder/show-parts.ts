// The Partes of a Série de TV (#4189): their shape and their words, the same on every client. Client-safe: the engine's
// `ShowPart` has all of it.

import { MARK_WORDS, type EpisodeMark } from './episode-marks.ts'

type Place = { readonly season: number; readonly number: number }

export type Part = {
  /** What to call it, as the engine says it. */
  readonly label: string
  readonly from: Place
  readonly to: Place
  /** The numbers of `from` and `to` in the whole show. */
  readonly absolute: { readonly from: number; readonly to: number }
  readonly year: number | null
  readonly endYear: number | null
  /** Its Episódios (tt...), in watching order. */
  readonly episodes: readonly string[]
  /** Hers, 1 to 10. */
  readonly rating: { readonly value: number; readonly date: string } | null
}

/** The server's answer for the web and the app, including a partial read. */
export type ShowPartsView = {
  readonly show: string
  readonly parts: readonly Part[]
  readonly sourceFailed?: true
}

export const PART_WORDS = {
  title: 'Partes',
  go: 'Ver os episódios',
  goLabel: (part: string) => `Ver os episódios de ${part}`,
  markLabel: (part: string) => `Vi esta parte, ${part}`,
  yourRating: 'Sua nota da parte',
  unrate: 'Tirar a nota da parte',
} as const

/** `MARK_WORDS`, for a whole part. */
export const PART_MARK: Record<EpisodeMark, string> = {
  ...MARK_WORDS,
  mark: 'Vi esta parte',
  undo: 'Desfazer Vi esta parte',
}

const code = ({ season, number }: Place) => `T${season}E${number}`

const between = (from: number, to: number, dash: string) =>
  from === to ? String(from) : `${from}${dash}${to}`

/** "T3E13 a T3E22 · nº 50 a 59 · 2019": where it is. The absolute numbers say nothing more in a show of one Temporada
 * (`seasons`). */
export const partPlace = (
  { from, to, absolute, year, endYear }: Part,
  seasons: number,
) =>
  [
    from.season === to.season && from.number === to.number
      ? code(from)
      : `${code(from)} a ${code(to)}`,
    seasons > 1 && `nº ${between(absolute.from, absolute.to, ' a ')}`,
    year !== null && between(year, endYear ?? year, '–'),
  ]
    .filter(Boolean)
    .join(' · ')

/** "10 episódios", "3 de 10 vistos" or "Vista": how much of it she watched. */
export function partSeen({ episodes }: Part, watched: ReadonlySet<string>) {
  const seen = episodes.filter((episode) => watched.has(episode)).length
  const total = episodes.length
  if (seen === 0) return total === 1 ? '1 episódio' : `${total} episódios`
  return seen === total ? 'Vista' : `${seen} de ${total} vistos`
}

/** "Nº 50 na série", among the facts of an Episódio: its Número absoluto, when the show has more than one Temporada. */
export const absoluteText = (absolute: number | undefined, seasons: number) =>
  absolute === undefined || seasons < 2 ? null : `Nº ${absolute} na série`

/** Her Nota of a show, when she gave none: what it comes from. */
export const DERIVED_RATING = 'Nota calculada pelos episódios ou pelas partes'
