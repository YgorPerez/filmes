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

/** "8 dez": a day close to today, whose year nobody asks (#1175). */
export function dayAndMonth(iso: string): string {
  const parts = partsOf(iso)
  return parts ? shortDate(iso, parts.year) : iso
}

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const

/** "sex, 20 nov": a Session's day, the one way every screen says it: the
 * Cartaz, the Link da Sessão and its "Quem é você?" (#272, #1037,
 * #1359). */
export function weekdayDate(iso: string): string {
  const parts = partsOf(iso)
  if (!parts) return iso
  const { year, month, day } = parts
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${weekday}, ${day} ${MONTHS[month - 1]}`
}

const two = (n: number) => String(n).padStart(2, '0')
/** "28 dez 2026, 14:05", on this device's clock. */
export function shortDateTime(ms: number) {
  const when = new Date(ms)
  const day = `${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}`
  return `${shortDate(day)}, ${two(when.getHours())}:${two(when.getMinutes())}`
}
