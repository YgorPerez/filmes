import { useSyncExternalStore } from 'react'
import { openStorage } from './billboard-marks'
import type { Vote } from './vote-swipe'
import type { BillboardPerson } from '@filmes/engine'
import type { PhoneFilm } from '#/platform/session-votes'
import type { LinkPerson } from '#/platform/session-link'
import { peekSheet } from './film-sheet-back'

// Recomendar opens the same-phone swipe over the new Cartaz (#1482). The
// address stays the Cartaz's (`?feito=aberta`): Nova Sessão leaves the new
// Session's id in this tab's storage as its post lands, and the Cartaz
// takes it once, on its first render. A reload, another tab or the page
// before the JavaScript open the Cartaz alone. Client only.

const KEY = 'filmes-escolher'

/** Where a Nova Sessão post went: a Session it opened asks for the swipe. */
export function askPhoneSwipe(to: string) {
  const url = new URL(to, window.location.origin)
  const opened = /^\/sessoes\/([^/]+)$/u.exec(url.pathname)?.[1]
  if (
    !opened ||
    opened === 'nova' ||
    url.searchParams.get('feito') !== 'aberta'
  )
    return
  try {
    sessionStorage.setItem(KEY, decodeURIComponent(opened))
  } catch {
    // Storage off: the Cartaz opens alone.
  }
}

/** Whether Nova Sessão just opened `session` and asked for the swipe. */
export function phoneAsked(session: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    return sessionStorage.getItem(KEY) === session
  } catch {
    return false
  }
}

/** The ask is taken: a reload opens the Cartaz alone. */
export function forgetPhoneAsk() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing kept, nothing to forget.
  }
}

// "Voltar à votação" (#1530): the same-phone turns stay in this browser
// while the flow is closed, until the match, and the Session's Votar
// reopens them on the turn and card where they stopped. Votar asks the
// route's swipe to open by an event: the head and the swipe are apart.

const VOTING = 'filmes-votacao:'
const OPEN_EVENT = 'filmes-votar'
const SAVED_EVENT = 'filmes-votacao'

/** Asks the Session page's swipe to open. */
export function openVoting(session: string) {
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: session }))
}

/** Calls `open` whenever Votar asks for the swipe of `session`; gives
 * what stops listening. */
export function onOpenVoting(session: string, open: () => void) {
  const listen = (event: Event) => {
    if ((event as CustomEvent<unknown>).detail === session) open()
  }
  window.addEventListener(OPEN_EVENT, listen)
  return () => window.removeEventListener(OPEN_EVENT, listen)
}

const local = () => (typeof window === 'undefined' ? null : openStorage())

/** The turns of `session` this browser keeps, as they were saved; null
 * with none or with storage off. */
export function savedVoting(session: string): unknown {
  try {
    const raw = local()?.getItem(VOTING + session)
    return raw ? (JSON.parse(raw) as unknown) : null
  } catch {
    return null
  }
}

const changed = (session: string) =>
  window.dispatchEvent(new CustomEvent(SAVED_EVENT, { detail: session }))

/** Keeps the turns of `session`, or forgets them (`null`). */
export function saveVoting(session: string, saved: unknown) {
  try {
    const storage = local()
    if (!storage) return
    const key = VOTING + session
    const before = storage.getItem(key)
    if (saved === null) storage.removeItem(key)
    else storage.setItem(key, JSON.stringify(saved))
    if ((before === null) !== (saved === null)) changed(session)
  } catch {
    // Full or off: the flow starts again next time.
  }
}

/** Calls `change` whenever the turns of `session` start or stop being
 * kept; gives what stops listening. */
function onSavedVoting(session: string, change: () => void) {
  const listen = (event: Event) => {
    if ((event as CustomEvent<unknown>).detail === session) change()
  }
  window.addEventListener(SAVED_EVENT, listen)
  return () => window.removeEventListener(SAVED_EVENT, listen)
}

/** Whether this browser keeps unfinished turns of `session`: Votar says
 * "Voltar à votação". False on the server and before the JavaScript. */
export function useVotingKept(session: string): boolean {
  return useSyncExternalStore(
    (change) => onSavedVoting(session, change),
    () => savedVoting(session) !== null,
    () => false,
  )
}

// The turns of the same-phone swipe (#1482, #1530), as plain data: the
// Dono's phone goes around the sofa, one Presente at a time, until a match
// (#1529).
//
// - Each turn is the engine's deck for her (`nextDeck`: the others' sins
//   first, then the films nobody voted on, the list's size), asked once
//   the post before it was kept (`waiting`). The phone asks for it after
//   whose turn came before; the server goes around the sofa, skipping who
//   is away and who has nothing left to vote on.
// - Nobody waits for it (#1584): once a turn ends, the hand-off to the
//   next one here shows at once, and her deck loads while the phone
//   changes hands. The server may skip her (nothing left to vote on): the
//   hand-off then names whoever it dealt. Only "Começar" tapped before the
//   deck came shows her cards loading.
// - The first turn is the Dono's who holds the phone (the server puts her
//   first), with no hand-off; anyone else's first turn has one.
// - Her turn needs at least one sim: with only nãos (or Vis), she goes
//   again, on a batch of 5 more films, with no hand-off (`again`); a batch
//   with no sim either asks Nada agradou? (`ask`, #1586), and her request
//   deals her a fresh turn. While someone here still waits for a turn
//   after hers, Nada agradou? passes the turn on instead (`pass`, #1643):
//   her turn ends with no sim, and only the last one here asks for
//   another list, which redoes it for everyone.
// - Each não is saved the moment she taps it (#1586: `no` of the step),
//   her Trocado at once, and Desfazer takes it back (`undoneNo`); the
//   turn's post carries the rest.
// - The first film every Presente here said yes to is the match, the
//   moment the last of them says it; alone, her first sim. It ends the
//   voting: tonight's film.
// - "Iara não está aqui" skips her: she votes by the Link, and stays out
//   of the phone's match. Whoever is left here may already agree on a
//   film (`match` of the deal).
// - With no deck for anyone here and no match, the voting ran out: the
//   film with the most sins here wins (`most`), or nothing, with no sim.
//
// Each turn that ends, or the sim that makes the match, posts that
// Presente's answers (`TurnPost`). The whole state is plain data, so the
// Session page keeps it while the flow is closed: "Voltar à votação"
// reopens it on the turn and card where they stopped.

/** The film a turn needs: its id and who said yes to it before her. */
export type TurnFilm = { id: string; yes: readonly string[] }

type TurnsScreen =
  | 'deal'
  | 'handoff'
  | 'cards'
  | 'ask'
  | 'match'
  | 'most'
  | 'out'
  | 'closed'

export type Turns<F extends TurnFilm = TurnFilm> = {
  /** Who takes turns, in order. */
  people: readonly string[]
  /** Who is not here tonight: she votes by the Link. */
  away: readonly string[]
  /** Whose turn; null before the first deal. */
  person: string | null
  /** The films of her turn, in order, and her answers so far. */
  deck: readonly F[]
  answers: readonly Vote[]
  /** Her turn goes on on more films: her deck before had no sim. */
  again: boolean
  /** What the next deal asks, while `waiting` (or on the `deal`
   * screen): `batch`, her deck had no sim (#1586). */
  ask: { after: string | null; again: boolean; batch?: boolean }
  /** Her deck is asked and has not come yet: the hand-off, or her cards
   * loading, show meanwhile (#1584). Absent in turns kept before. */
  waiting?: boolean
  screen: TurnsScreen
  /** The match, or the film with the most sins; `confirmed` when the
   * engine already made it tonight's film. */
  film: F | null
  confirmed: boolean
}

/** What a turn that ends sends: her answers, as the link's deck does, and
 * the films she was dealt. */
export type TurnPost = {
  person: string
  deck: string[]
  yes: string[]
  no: string[]
  like: string[]
  dislike: string[]
  never: string[]
}

/** The next turn, as the server deals it (`PhoneDeal`). */
export type Deal<F extends TurnFilm> = {
  person: string | null
  films: readonly F[]
  match: F | null
  most: F | null
  tonight: F | null
}

/** A step of the turns: what they become, the turn's post when it ends,
 * and the film of a não to save now (#1586). */
type Step<F extends TurnFilm> = {
  turns: Turns<F>
  post: TurnPost | null
  no: string | null
}

const here = (t: Turns<TurnFilm>) => {
  const away = new Set(t.away)
  return t.people.filter((p) => !away.has(p))
}

/** Before the first deal: the Dono's phone, so no hand-off before hers. */
export function startTurns<F extends TurnFilm>(
  people: readonly string[],
): Turns<F> {
  return {
    people,
    away: [],
    person: null,
    deck: [],
    answers: [],
    again: false,
    ask: { after: null, again: false },
    waiting: false,
    screen: 'deal',
    film: null,
    confirmed: false,
  }
}

/** Whether a deal is asked for: before the first one, and between turns
 * while the hand-off shows. Turns kept before #1584 have no `waiting`. */
export const asking = (t: Turns<TurnFilm>) =>
  t.screen === 'deal' || t.waiting === true

/** Who the phone guesses goes next after `after`, as the server's turn
 * order does: around the sofa, skipping who is away. The server may still
 * skip her, with nothing left to vote on. */
function guessNext(t: Turns<TurnFilm>, after: string): string {
  const people = new Set(here(t))
  const at = t.people.indexOf(after)
  const order = [...t.people.slice(at + 1), ...t.people.slice(0, at + 1)]
  return order.find((p) => people.has(p)) ?? after
}

/** Whether more than one Presente takes turns tonight. */
export const together = (t: Turns<TurnFilm>) => here(t).length > 1

/** The deal came: her deck, or how the voting ended. Null: the Session no
 * longer opens on this phone. */
export function dealt<F extends TurnFilm>(
  t: Turns<F>,
  deal: Deal<F> | null,
): Turns<F> {
  if (!asking(t)) return t
  const done = { ...t, waiting: false }
  if (deal === null) return { ...done, screen: 'closed' }
  if (deal.tonight)
    return { ...done, screen: 'match', film: deal.tonight, confirmed: true }
  if (deal.person === null) {
    if (deal.match) return { ...done, screen: 'match', film: deal.match }
    return deal.most
      ? { ...done, screen: 'most', film: deal.most }
      : { ...done, screen: 'out' }
  }
  const turn = {
    ...done,
    person: deal.person,
    deck: deal.films,
    answers: [],
    // Only a batch is her turn going on (#1586): after her Nada agradou?
    // she has a fresh one.
    again: deal.person === t.person && t.ask.again && t.ask.batch === true,
  }
  // The first turn is on the Dono's phone, in her hands already (the
  // server puts her first); anyone else's has the hand-off (#1584).
  if (t.screen === 'deal' && t.ask.after === null)
    return {
      ...turn,
      screen: deal.person === t.people[0] ? 'cards' : 'handoff',
    }
  // The hand-off (or her cards, loading) already shows: she keeps it,
  // with her deck. The server dealt someone else: the hand-off names her.
  if (deal.person === t.person && t.screen !== 'deal')
    return { ...turn, screen: t.screen }
  if (turn.again) return { ...turn, screen: 'cards' }
  return { ...turn, screen: 'handoff' }
}

/** Her answers so far, to send: her nãos went as she tapped them. */
function postOf<F extends TurnFilm>(t: Turns<F>): TurnPost {
  const of = (vote: Vote) =>
    t.deck.filter((_, i) => t.answers[i] === vote).map((f) => f.id)
  return {
    person: t.person ?? '',
    deck: t.deck.map((f) => f.id),
    yes: of('yes'),
    no: [],
    like: of('like'),
    dislike: of('dislike'),
    never: of('never'),
  }
}

/** Her answer to the card she is on. */
export function answer<F extends TurnFilm>(t: Turns<F>, vote: Vote): Step<F> {
  const film = t.deck[t.answers.length]
  if (t.screen !== 'cards' || film === undefined || t.person === null)
    return { turns: t, post: null, no: null }
  const person = t.person
  const turns = { ...t, answers: [...t.answers, vote] }
  const no = vote === 'no' ? film.id : null
  const others = here(t).filter((p) => p !== person)
  const yes = new Set(film.yes)
  if (vote === 'yes' && others.every((p) => yes.has(p)))
    return {
      turns: { ...turns, screen: 'match', film },
      post: postOf(turns),
      no,
    }
  if (turns.answers.length < turns.deck.length) return { turns, post: null, no }
  // Her deck is done: the next turn is dealt after her post is kept, and
  // the phone does not wait for it (#1584). With no sim she goes again,
  // her cards loading, on a batch of 5 (#1586); else the hand-off to the
  // next one here. A batch with no sim either asks what she wants.
  const again = !turns.answers.includes('yes')
  if (again && t.again)
    return { turns: { ...turns, screen: 'ask' }, post: postOf(turns), no }
  return {
    turns: {
      ...turns,
      person: again ? person : guessNext(t, person),
      deck: [],
      answers: [],
      again,
      screen: again ? 'cards' : 'handoff',
      ask: again
        ? { after: person, again, batch: true }
        : { after: person, again },
      waiting: true,
    },
    post: postOf(turns),
    no,
  }
}

/** The film whose saved não her Desfazer takes back (#1586), or null
 * when her last answer of this turn is no não. */
export function undoneNo<F extends TurnFilm>(t: Turns<F>): string | null {
  const at = t.answers.length - 1
  return t.screen === 'cards' && !t.waiting && t.answers[at] === 'no'
    ? (t.deck[at]?.id ?? null)
    : null
}

/** Nada agradou? sent (#1586): her fresh turn, her cards loading from the
 * list her request redid. */
export const asked = <F extends TurnFilm>(t: Turns<F>): Turns<F> =>
  t.screen === 'ask'
    ? {
        ...t,
        deck: [],
        answers: [],
        again: false,
        screen: 'cards',
        ask: { after: t.person, again: true },
        waiting: true,
      }
    : t

/** Who waits for a turn after hers, around the sofa from the Dono:
 * Nada agradou? passes the turn on to her (#1643). Null for the last one
 * here, whose Nada agradou? asks for another list. */
export function waitingAfter(t: Turns<TurnFilm>): string | null {
  if (t.person === null) return null
  const people = here(t)
  const at = people.indexOf(t.person)
  return at === -1 ? null : (people[at + 1] ?? null)
}

/** "Passar a vez" on Nada agradou? (#1643): her turn ends with no sim,
 * her answers already sent, and the hand-off goes to whoever waits after
 * her, as after a turn. */
export function pass<F extends TurnFilm>(t: Turns<F>): Turns<F> {
  const next = t.screen === 'ask' ? waitingAfter(t) : null
  if (next === null || t.person === null) return t
  return {
    ...t,
    person: next,
    deck: [],
    answers: [],
    again: false,
    screen: 'handoff',
    ask: { after: t.person, again: false },
    waiting: true,
  }
}

/** Desfazer: takes back her last answer of this turn. */
export function undo<F extends TurnFilm>(t: Turns<F>): Turns<F> {
  return t.screen === 'cards' && !t.waiting && t.answers.length > 0
    ? { ...t, answers: t.answers.slice(0, -1) }
    : t
}

/** The hand-off's "Começar": her deck. */
export const begin = <F extends TurnFilm>(t: Turns<F>): Turns<F> =>
  t.screen === 'handoff' ? { ...t, screen: 'cards' } : t

/** "Iara não está aqui": she skips her turn and votes by the Link. Only
 * while someone else is here. The hand-off goes to the next one at once,
 * as after a turn (#1584). */
export function skip<F extends TurnFilm>(t: Turns<F>): Turns<F> {
  if (t.screen !== 'handoff' || !together(t) || t.person === null) return t
  const away = { ...t, away: [...t.away, t.person] }
  return {
    ...away,
    person: guessNext(away, t.person),
    deck: [],
    answers: [],
    again: false,
    screen: 'handoff',
    ask: { after: t.person, again: false },
    waiting: true,
  }
}

/** Whether the voting is still going: "Voltar à votação" reopens it. */
export const unfinished = (t: Turns<TurnFilm>) =>
  t.screen === 'deal' ||
  t.screen === 'handoff' ||
  t.screen === 'cards' ||
  t.screen === 'ask'

/** Her cards are asked and not here yet: "Começar" came first. */
export const loading = (t: Turns<TurnFilm>) =>
  t.screen === 'cards' && t.waiting === true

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
