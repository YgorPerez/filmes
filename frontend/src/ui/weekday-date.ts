import { MONTHS, partsOf } from '@filmes/finder/dates'

// Apart from `dates.ts`, whose other words no page needs before it opens: the titles of `page-pending.ts` read this in
// the entry.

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
