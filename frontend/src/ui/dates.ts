import { FOLLOW_ROWS } from '@filmes/finder/you-words'
import { MONTHS, partsOf, shortDate } from '@filmes/finder/dates'

// The dates a page shows, in PT-BR and short (#268): "1 jun 2025", and the
// year left out when the caller says it is the current one. Code, not a
// component: a screen's `Meta` line and the page titles take it.

export { MONTHS, shortDate }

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

/** "8 dez": a day close to today, whose year nobody asks (#1175). */
export function dayAndMonth(iso: string): string {
  const parts = partsOf(iso)
  return parts ? shortDate(iso, parts.year) : iso
}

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

export const TAB_LANDINGS = {
  explore: {
    title: 'Explorar',
  },
  friends: {
    title: 'Amigos',
    /** What the ⋯ beside the title opens (#2972): her follows, the Pessoas
     * and Bloqueados, out of the Feed's way (#1976). */
    more: 'Mais em Amigos',
    following: FOLLOW_ROWS.following,
    followers: FOLLOW_ROWS.followers,
    people: 'Pessoas',
    blocked: 'Bloqueados',
  },
  you: {
    signedInAs: 'Entrou com',
    profile: 'Seu Perfil',
    settings: 'Ajustes',
    pushFailing: 'envio falhando',
    logout: 'Sair',
  },
} as const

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
  label: TAB_LANDINGS.explore.title,
} as const

/** A list in words (#2029), the one join of the app's copy: "a, b e c"; `last` is the word before the last item ("ou"
 * for choices). */
export const listed = (items: readonly string[], last: 'e' | 'ou' = 'e') =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${last} ${items.at(-1)}`
