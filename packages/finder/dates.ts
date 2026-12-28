// The short date a page shows, in PT-BR (#268): "1 jun 2025", and the
// year left out when the caller says it is the current one. Shared by the
// web pages and the Finder TV (#2134), so both write a date the same way.

export const MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
] as const

/** A month in full, for a sentence or a title. */
export const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const

const DAY = /^(\d{4})-(\d{2})-(\d{2})/

/** The calendar day of an ISO date or timestamp, as written: no time zone
 * moves it. */
export function partsOf(iso: string) {
  const match = DAY.exec(iso)
  if (!match) return null
  const [, year, month, day] = match.map(Number) as [
    number,
    number,
    number,
    number,
  ]
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { year, month, day }
}

/** "1 jun 2025"; "1 jun" when `currentYear` is its year. Anything that is
 * not an ISO date comes back as it is. */
export function shortDate(iso: string, currentYear?: number): string {
  const parts = partsOf(iso)
  if (!parts) return iso
  const { year, month, day } = parts
  const date = `${day} ${MONTHS[month - 1]}`
  return year === currentYear ? date : `${date} ${year}`
}

/** The day an Episódio first aired and Hoje, both from the engine. Hoje alone:
 * its season's calendar was read and has no day for it. */
export type AirDate = { airDate?: string; today?: string }

/** Only a confirmed air date still to come stops automatic advance. */
export function futureAirDate(
  episode?: AirDate | null,
): episode is Required<AirDate> {
  return (
    !!episode?.airDate && !!episode.today && episode.airDate > episode.today
  )
}

/** Whether the count to `next` has the site to ask again as it starts: the
 * day it airs was not known when the Episódio before it opened (#4413). */
export const asksAirDate = (next: AirDate & { missing?: unknown }) =>
  !next.missing && !next.airDate

/** Whether the site's answer says that `episode` is still to air. */
export const stillToAir = (episode: string, answer: unknown): boolean =>
  futureAirDate(
    (
      answer as {
        allEpisodes?: readonly (AirDate & { episode: string })[]
      } | null
    )?.allEpisodes?.find((row) => row.episode === episode),
  )

/** "8 dez": a day close to today, whose year nobody asks (#1175). */
export function dayAndMonth(iso: string): string {
  const parts = partsOf(iso)
  return parts ? shortDate(iso, parts.year) : iso
}
