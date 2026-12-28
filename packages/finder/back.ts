// Android Back (#2149, #2170, map #2146), above the router (#2755): the app
// decides every step, so Back never lands on the login or the picker once
// she is in, and Início closes the app only on a second press.

import {
  back as filterBack,
  type FilterNavigation,
} from './filter-navigation.ts'
import { similarOn } from './similar-list.ts'

type Search = {
  query?: string
  editing?: boolean
  /** The facet open over the facets (#2770). */
  facet?: string
  /** The facet opened straight from its chip in Explorar's row. */
  straight?: boolean
  draft?: unknown
  rating?: unknown
  back?: unknown
  /** What opened the filters she left: Filtros or a facet's chip (#2918). */
  returned?: string
}

export type BackScreen = {
  kind: string
  shelves?: boolean
  /** Another profile on its way in (#3672). */
  entering?: boolean
  film?: unknown
  fromSession?: unknown
  /** What opened this title: a Histórico (#2885), or another title (#2978);
   * and the person's page that opened O que assistir? (#4518). */
  from?: unknown
  /** The title whose theme opened this Explorar (#3842). */
  exploredFrom?: unknown
  /** The filters over the Parecidos of its title (#3841). */
  similar?: Search & { film: string; filters?: unknown }
  pending?: unknown
  search?: Search
  back?: unknown
  list?: unknown
  menu?: unknown
  /** Ajustes, over Você (#2972). */
  settings?: true
  /** The PIN of what waits in Você, over it (#3425). */
  unlock?: true
  /** The pairing's QR: only the TV has one (#3039). */
  qr?: string
  /** Ajustes técnicos, over the Casa (#2988). */
  technical?: true
}

export type BackStep<S> =
  /** Início: the first press warns, a second soon after closes the app. */
  | { step: 'exit' }
  /** Quem vai assistir?: gives up the change of profile on its way. Whoever
   * was in has left, and their PIN is due again (#3671). */
  | { step: 'picker' }
  /** Not the app's: the picker's PIN prompt takes it, or the app closes. */
  | { step: 'system' }
  /** Her Início, the shelves she has. */
  | { step: 'home'; clearSelection?: true }
  /** Her last shelves, or her launch again when she has none. */
  | { step: 'return-home' }
  /** Her last shelves, or the app closes when she has none. */
  | { step: 'leave' }
  /** The phone's launch again, which opens on her profile. */
  | { step: 'launch' }
  /** The profiles with downloads, with the way back to Você. */
  | { step: 'downloads'; menu?: unknown }
  /** A shelf screen again, opening it if it was still on its way. */
  | { step: 'shelf'; to: S }
  | { step: 'show'; to: S; clearSelection?: true }

/** Pages before she is in, which Back leaves behind once she is. */
const OUTSIDE = new Set(['login', 'profiles', 'pair'])

/** Whether a device the Casa took out leaves this page (#3373): every one but
 * the way in and Downloads, whose files stay on the phone (ADR 0014). */
export const leavesWithCasa = (kind: string) =>
  !['login', 'pair', 'downloads'].includes(kind)

/** What Back does on a screen; `shell`: her shelves are open behind it. */
export function backStep<S extends BackScreen>(
  screen: S,
  shell: boolean,
): BackStep<S> {
  const step = nextStep(screen, shell)
  if (step.step === 'show' && shell && OUTSIDE.has(step.to.kind))
    return { step: 'return-home' }
  return step
}

function nextStep<S extends BackScreen>(
  screen: S,
  shell: boolean,
): BackStep<S> {
  const show = (to: unknown): BackStep<S> => ({ step: 'show', to: to as S })
  switch (screen.kind) {
    case 'start':
      if (screen.entering) return { step: 'picker' }
      if (screen.shelves) return { step: 'exit' }
      return shell ? { step: 'home' } : { step: 'system' }
    case 'error':
      return { step: 'leave' }
    case 'downloads':
      return screen.menu ? show(screen.menu) : { step: 'return-home' }
    case 'library':
    case 'unlock':
      return {
        step: 'downloads',
        ...(screen.menu !== undefined && { menu: screen.menu }),
      }
    case 'menu':
      if (screen.unlock) return show({ ...screen, unlock: undefined })
      if (screen.settings)
        return show({ ...screen, settings: undefined, focus: 'settings' })
      return screen.back
        ? { step: 'shelf', to: screen.back as S }
        : { step: 'return-home' }
    // Você on the phone, and what was behind it on the TV.
    case 'toWatch':
      return show(screen.menu ?? screen.back)
    case 'accounts':
      return screen.menu ? show(screen.menu) : { step: 'return-home' }
    case 'household':
      return show(
        screen.technical
          ? {
              ...screen,
              technical: undefined,
              focus: 'Ajustes técnicos',
            }
          : screen.menu,
      )
    case 'device':
    case 'reports':
    case 'services':
    case 'site':
      return show(screen.menu)
    case 'import':
    case 'social':
      return show(screen.back ?? screen.menu)
    case 'about':
    case 'remote':
      return show(screen.back)
    case 'pair':
      return screen.qr
        ? { step: 'system' }
        : // From Sua Conta with no Casa (#3199), or from the login.
          show(screen.back ?? { kind: 'login', from: 'pair' })
    case 'login':
      return screen.back
        ? show({ ...screen.back, from: 'password' })
        : { step: 'system' }
    case 'you':
    case 'friends':
    case 'connect':
    case 'sessions':
      return screen.back ? show(screen.back) : { step: 'launch' }
    case 'session':
    case 'ask':
      return show(screen.list ?? screen.from ?? screen.back)
    // The page of a studio, a country or a language (#3818), over the title
    // that opened it.
    case 'facet':
      return screen.search?.editing
        ? show({ ...screen, search: outOfFilters(screen.search) })
        : show(screen.back)
    // And of a person (#4518).
    case 'name':
      return show(screen.back)
    case 'shelf':
      return shelfStep(screen)
    default:
      return { step: 'system' }
  }
}

/** One level up from the filters' two screens (#2770, spec #2709 D7): from a
 * facet to the facets, from the facets out, leaving what she chose there. A
 * facet a chip of the row opened goes back to the page under them. */
function outOfFilters(search: Search): Search {
  const level = search.straight
    ? ({ level: 'closed' } as const)
    : filterBack(filterLevel(search))
  if (level.level === 'facets') return { ...search, facet: undefined }
  return {
    ...search,
    editing: false,
    facet: undefined,
    straight: undefined,
    draft: undefined,
    returned: (search.straight && search.facet) || 'filters',
  }
}

/** Início, Explorar and a title page, all on her shelves. */
function shelfStep<S extends BackScreen>(screen: S): BackStep<S> {
  const similar = similarOn(screen)
  if (similar?.editing)
    return {
      step: 'show',
      to: { ...screen, similar: { ...similar, ...outOfFilters(similar) } },
    }
  if (screen.film) {
    if (screen.fromSession) return { step: 'show', to: screen.fromSession as S }
    if (screen.from) return { step: 'show', to: screen.from as S }
    if (screen.pending && !screen.search) return { step: 'home' }
    return { step: 'show', to: { ...screen, film: undefined } }
  }
  const { search } = screen
  if (search?.editing)
    return { step: 'show', to: { ...screen, search: outOfFilters(search) } }
  if (search?.rating)
    return {
      step: 'show',
      to: { ...screen, search: { ...search, rating: undefined } },
    }
  if (search && !search.back && screen.exploredFrom)
    return { step: 'show', to: screen.exploredFrom as S }
  if (search) {
    if (screen.pending && !search.back)
      return { step: 'home', clearSelection: true }
    return {
      step: 'show',
      to: { ...screen, search: search.back as Search | undefined },
      clearSelection: true,
    }
  }
  return { step: 'exit' }
}

/** The filters' level a search shows. */
export function filterLevel(search: Search): FilterNavigation {
  if (!search.editing) return { level: 'closed' }
  return search.facet === undefined
    ? { level: 'facets' }
    : { level: 'facet', facet: search.facet }
}

/** Which name of the title she left by (#4518) is only for the return from it. */
export function dismissCredit<
  S extends { film?: { id: string; credit?: unknown } },
>(screen: S) {
  return screen.film?.credit
    ? { ...screen, film: { ...screen.film, credit: undefined } }
    : screen
}
