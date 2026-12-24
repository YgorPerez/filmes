import { MONTH_NAMES, partsOf, shortDate } from '@filmes/finder/dates'

// The dates a page shows, in PT-BR and short (#268): "1 jun 2025", and the
// year left out when the caller says it is the current one. Code, not a
// component: a screen's `Meta` line and the page titles take it.

export { MONTHS, dayAndMonth, shortDate } from '@filmes/finder/dates'
export { listed } from '@filmes/finder/words'
export { weekdayDate } from './weekday-date'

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

/** "20 nov 2026, 22:54", in Brasília's time, from an instant. */
export function dateTime(iso: string) {
  const local = new Date(iso).toLocaleString('sv-SE', {
    timeZone: 'America/Sao_Paulo',
  })
  return `${shortDate(local)}, ${local.slice(11, 16)}`
}

/** The way back from a screen under Você to its landing (#994). */
export const YOU_BACK = { href: '/voce', label: 'Você' } as const

/** The way back from a screen of Ajustes (#2972). */
export const SETTINGS_BACK = {
  href: '/voce/ajustes',
  label: 'Ajustes',
} as const

/** The way back from the terms, the privacy policy and the credits (#2945). */
export const ABOUT_BACK = {
  href: '/voce/sobre',
  label: 'Sobre o Finder',
} as const

/** The way back from a screen under Explorar to its landing (#992). */
export const BACK_TO_EXPLORE = {
  href: '/explorar',
  label: 'Explorar',
} as const
