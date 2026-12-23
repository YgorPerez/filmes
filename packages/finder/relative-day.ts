import { MONTHS, partsOf } from './dates.ts'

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
