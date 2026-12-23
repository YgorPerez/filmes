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

const WEEKDAYS = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
]

const DAY_MS = 86_400_000

const utc = (iso: string) => {
  const parts = partsOf(iso)
  return parts && Date.UTC(parts.year, parts.month - 1, parts.day)
}

/** A Sessão's day from today: "Hoje", "Ontem", the weekday alone within the
 * week ("Sexta"), then "Sexta, 21 nov". Without today, the last; the date
 * itself when it is not one. */
export function relativeDay(iso: string, today: string | null) {
  const when = utc(iso)
  if (when === null) return iso
  const now = today === null ? null : utc(today)
  const ago = now === null ? null : Math.round((now - when) / DAY_MS)
  const date = new Date(when)
  const weekday = WEEKDAYS[date.getUTCDay()] ?? ''
  if (ago === 0) return 'Hoje'
  if (ago === 1) return 'Ontem'
  if (ago !== null && ago > 1 && ago < 7) return weekday
  return `${weekday}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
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
