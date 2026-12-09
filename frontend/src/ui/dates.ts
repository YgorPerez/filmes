// The dates a page shows, in PT-BR and short (#268): "1 jun 2025", and the
// year left out when the caller says it is the current one. Code, not a
// component: a screen's `Meta` line and the page titles take it.

const MONTHS = [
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

const MONTH_NAMES = [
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

const WEEKDAYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const

const DAY = /^(\d{4})-(\d{2})-(\d{2})/

/** The calendar day of an ISO date or timestamp, as written: no time zone
 * moves it. */
function partsOf(iso: string) {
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

/** "sex, 20 nov": a Session's day, for its page title. */
export function weekdayDate(iso: string): string {
  const parts = partsOf(iso)
  if (!parts) return iso
  const { year, month, day } = parts
  const weekday = WEEKDAYS[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]
  return `${weekday}, ${day} ${MONTHS[month - 1]}`
}

/** "Sex, 20 nov": a Session's day as every Session screen says it, the
 * guest's pages too (#272, #1037). */
export function sessionDay(iso: string): string {
  const day = weekdayDate(iso)
  return day.charAt(0).toUpperCase() + day.slice(1)
}

const CLOCK = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'America/Sao_Paulo',
})

/** "20h05": an instant's hour in São Paulo, where the nights are (#1037);
 * null for what is not one. */
export function clockTime(iso: string | null): string | null {
  if (iso === null) return null
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return null
  return CLOCK.format(at).replace(':', 'h')
}

/** "20 de dezembro de 2026": a date a promise names (#606). */
export function longDate(iso: string): string {
  const parts = partsOf(iso)
  if (!parts) return iso
  const { year, month, day } = parts
  return `${day} de ${MONTH_NAMES[month - 1]} de ${year}`
}
