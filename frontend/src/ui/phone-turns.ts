import type { Vote } from './vote-swipe'

// The turns of the same-phone swipe (#1482), as plain data: the Dono's
// phone goes around the sofa, one Presente at a time.
//
// - Everyone votes on the same N films (#1511): each turn's deck is the
//   Session's screen when her turn starts, read again after the turn
//   before was sent, so a film the não of someone before her took out is
//   replaced by the next one in her deck.
// - The first film every Presente here said yes to is the match, the
//   moment the last of them says it; alone, her first sim. It ends the
//   voting: the engine makes it tonight's film.
// - "Iara não está aqui" skips her turn, and she stays out of tonight's
//   match; when she was the last, the match is the first film everyone
//   here said yes to, if there is one.
// - With no match once the last one's deck is done, the voting is over
//   (`empty`): the Ordem, on the link, is the fallback.
//
// Each turn that ends, or the sim that makes the match, posts that
// Presente's answers (`TurnPost`).

export type TurnsScreen = 'cards' | 'handoff' | 'match' | 'more' | 'empty'

export type Turns = {
  /** Who takes turns, in order. */
  people: readonly string[]
  /** Who is not here tonight. */
  away: readonly string[]
  /** Whose turn: her place in `people`. */
  turn: number
  /** The films of her turn, in order, and her answers so far. */
  deck: readonly string[]
  answers: readonly Vote[]
  /** Each one's sim films so far tonight. */
  yes: Readonly<Record<string, readonly string[]>>
  screen: TurnsScreen
  match: string | null
}

/** What a turn that ends sends: her answers, as the link's deck does. */
export type TurnPost = {
  person: string
  yes: string[]
  no: string[]
  like: string[]
  dislike: string[]
  never: string[]
}

type Step = { turns: Turns; post: TurnPost | null }

const here = (t: Turns) => {
  const away = new Set(t.away)
  return t.people.filter((p) => !away.has(p))
}

/** Whose turn comes after `from` in `people`, skipping who is away; -1
 * when nobody. */
const nextAfter = (t: Turns, from: number) => {
  const away = new Set(t.away)
  return t.people.findIndex((p, i) => i > from && !away.has(p))
}

/** The first round: the Dono's phone, so no hand-off before her deck. */
export function startTurns(
  people: readonly string[],
  films: readonly string[],
): Turns {
  return {
    people,
    away: [],
    turn: 0,
    deck: films,
    answers: [],
    yes: {},
    screen: films.length > 0 ? 'cards' : 'empty',
    match: null,
  }
}

/** Whether more than one Presente takes turns tonight. */
export const together = (t: Turns) => here(t).length > 1

/** Her answers so far, to send. */
function postOf(t: Turns): TurnPost {
  const person = t.people[t.turn]!
  const of = (vote: Vote) => t.deck.filter((_, i) => t.answers[i] === vote)
  return {
    person,
    yes: of('yes'),
    no: of('no'),
    like: of('like'),
    dislike: of('dislike'),
    never: of('never'),
  }
}

/** Whether everyone here but `person` said yes to `film` tonight. */
const othersSaidYes = (t: Turns, person: string, film: string) =>
  here(t)
    .filter((p) => p !== person)
    .every((p) => t.yes[p]?.includes(film))

/** Her answer to the card she is on. */
export function answer(t: Turns, vote: Vote): Step {
  const film = t.deck[t.answers.length]
  if (t.screen !== 'cards' || film === undefined)
    return { turns: t, post: null }
  const person = t.people[t.turn]!
  const turns = { ...t, answers: [...t.answers, vote] }
  const post = postOf(turns)
  const yes = { ...turns.yes, [person]: post.yes }
  if (vote === 'yes' && othersSaidYes(t, person, film))
    return { turns: { ...turns, yes, screen: 'match', match: film }, post }
  if (turns.answers.length < turns.deck.length) return { turns, post: null }
  // Her deck is done: the next one's deck is the screen after her post.
  const next = nextAfter(t, t.turn)
  return {
    turns: { ...turns, yes, screen: next === -1 ? 'empty' : 'more' },
    post,
  }
}

/** Desfazer: takes back her last answer of this turn. */
export function undo(t: Turns): Turns {
  return t.screen === 'cards' && t.answers.length > 0
    ? { ...t, answers: t.answers.slice(0, -1) }
    : t
}

/** The hand-off's "Começar": her deck. */
export const begin = (t: Turns): Turns =>
  t.screen === 'handoff' ? { ...t, screen: 'cards' } : t

/** The first film everyone here said yes to, in the order the first of
 * them said it; none alone with no sim. */
function matchHere(t: Turns): string | null {
  const [first] = here(t)
  if (first === undefined) return null
  return (
    (t.yes[first] ?? []).find((film) => othersSaidYes(t, first, film)) ?? null
  )
}

/** "Iara não está aqui": she skips her turn and stays out tonight. Only
 * while someone else is here. */
export function skip(t: Turns): Turns {
  if (t.screen !== 'handoff' || !together(t)) return t
  const person = t.people[t.turn]!
  const away = { ...t, away: [...t.away, person] }
  const next = nextAfter(away, t.turn)
  if (next !== -1) return { ...away, turn: next }
  // She was the last: whoever is here may already agree on a film.
  const match = matchHere(away)
  return match === null
    ? { ...away, screen: 'empty' }
    : { ...away, screen: 'match', match }
}

/** The next one's turn, on `films`, the screen after the last post: the
 * same N films, with what a não took out replaced. */
export function nextTurn(t: Turns, films: readonly string[]): Turns {
  const next = nextAfter(t, t.turn)
  if (t.screen !== 'more') return t
  if (next === -1 || films.length === 0) return { ...t, screen: 'empty' }
  return {
    ...t,
    turn: next,
    deck: films,
    answers: [],
    screen: 'handoff',
  }
}
