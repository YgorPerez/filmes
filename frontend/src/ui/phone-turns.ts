import type { Vote } from './vote-swipe'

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
//   again, on more films, with no hand-off (`again`).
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

export type TurnsScreen =
  | 'deal'
  | 'handoff'
  | 'cards'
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
   * screen). */
  ask: { after: string | null; again: boolean }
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

type Step<F extends TurnFilm> = { turns: Turns<F>; post: TurnPost | null }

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
  const people = here(t)
  const at = t.people.indexOf(after)
  const order = [...t.people.slice(at + 1), ...t.people.slice(0, at + 1)]
  return order.find((p) => people.includes(p)) ?? after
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
    again: deal.person === t.person && t.ask.again,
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

/** Her answers so far, to send. */
function postOf<F extends TurnFilm>(t: Turns<F>): TurnPost {
  const of = (vote: Vote) =>
    t.deck.filter((_, i) => t.answers[i] === vote).map((f) => f.id)
  return {
    person: t.person ?? '',
    deck: t.deck.map((f) => f.id),
    yes: of('yes'),
    no: of('no'),
    like: of('like'),
    dislike: of('dislike'),
    never: of('never'),
  }
}

/** Her answer to the card she is on. */
export function answer<F extends TurnFilm>(t: Turns<F>, vote: Vote): Step<F> {
  const film = t.deck[t.answers.length]
  if (t.screen !== 'cards' || film === undefined || t.person === null)
    return { turns: t, post: null }
  const person = t.person
  const turns = { ...t, answers: [...t.answers, vote] }
  const others = here(t).filter((p) => p !== person)
  const yes = new Set(film.yes)
  if (vote === 'yes' && others.every((p) => yes.has(p)))
    return {
      turns: { ...turns, screen: 'match', film },
      post: postOf(turns),
    }
  if (turns.answers.length < turns.deck.length) return { turns, post: null }
  // Her deck is done: the next turn is dealt after her post is kept, and
  // the phone does not wait for it (#1584). With no sim she goes again,
  // her cards loading; else the hand-off to the next one here.
  const again = !turns.answers.includes('yes')
  return {
    turns: {
      ...turns,
      person: again ? person : guessNext(t, person),
      deck: [],
      answers: [],
      again,
      screen: again ? 'cards' : 'handoff',
      ask: { after: person, again },
      waiting: true,
    },
    post: postOf(turns),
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
  t.screen === 'deal' || t.screen === 'handoff' || t.screen === 'cards'

/** Her cards are asked and not here yet: "Começar" came first. */
export const loading = (t: Turns<TurnFilm>) =>
  t.screen === 'cards' && t.waiting === true
