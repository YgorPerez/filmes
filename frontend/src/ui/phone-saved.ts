import type { BillboardPerson } from '@filmes/engine'
import type { PhoneFilm } from '#/platform/phone-swipe'
import type { LinkPerson } from '#/platform/session-link'
import { peekSheet } from './film-sheet-back'
import type { Turns } from './phone-turns'

// What the same-phone swipe (`phone-swipe.tsx`) leaves behind while its
// flow is closed: the turns this browser keeps, and the mark Back from a
// name follows to the swipe (#1530, #1534).

/** The turns as this browser keeps them while the flow is closed. */
export type SavedTurns = {
  turns: Turns<PhoneFilm>
  rewatch: string[]
  people: BillboardPerson[]
  voters: LinkPerson[]
}

const SCREENS = new Set(['deal', 'handoff', 'cards', 'ask'])

/** `saved`, when it is turns this version of the app kept and the voting
 * was still going; else null. */
export function savedTurnsOf(saved: unknown): SavedTurns | null {
  if (typeof saved !== 'object' || saved === null) return null
  const s = saved as Partial<SavedTurns>
  const t = s.turns as Partial<Turns<PhoneFilm>> | undefined
  if (
    !t ||
    !Array.isArray(t.people) ||
    !Array.isArray(t.away) ||
    !Array.isArray(t.deck) ||
    !Array.isArray(t.answers) ||
    typeof t.ask !== 'object' ||
    !SCREENS.has(String(t.screen)) ||
    !Array.isArray(s.rewatch) ||
    !Array.isArray(s.people) ||
    !Array.isArray(s.voters)
  )
    return null
  return s as SavedTurns
}

/** What the swipe marks for Back from a name in a film's sheet (#1534):
 * the Session; the turns themselves are the ones this browser keeps. */
export type KeptPhone = { phone: string }

/** Whether Back from a name comes to `session`'s swipe. */
export function keptPhone(session: string): KeptPhone | null {
  const kept = peekSheet()?.state as Partial<KeptPhone> | undefined
  return kept?.phone === session ? { phone: session } : null
}
