import type { Vote } from './vote-swipe'

// The turns of the same-phone swipe (#1482), as plain data: the Dono's
// phone goes around the sofa, one Presente at a time.
//
// - The first swipes the whole deck; each next one sees only the films
//   the one before said sim to.
// - The first sim of the last Presente is the match. Alone, her first sim.
// - "Iara não está aqui" skips her turn, and she stays out of tonight's
//   match; when she was the last, the one before is, and her first sim
//   (the first of this deck) is the match.
// - A round with no match (a deck that ran out with no sim, or the last
//   one's) asks for the next batch of the same list, without what anybody
//   answered tonight, and starts again with the first Presente.
// - "Continuar votando" goes back to the last one's deck, where her next
//   sim is a new match; when the deck is done, the next batch.
//
// Each turn that ends posts that Presente's answers (`TurnPost`). Her
// latest submission counts (#205), so her sim films of earlier rounds go
// again with the new ones.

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
  /** Whether the deck is someone's sim films (not a fresh batch). */
  passed: boolean
  /** Every film anybody answered tonight on this phone. */
  answered: readonly string[]
  /** Each one's sim films of earlier turns, sent again with hers. */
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
    passed: false,
    answered: [],
    yes: {},
    screen: films.length > 0 ? 'cards' : 'empty',
    match: null,
  }
}

/** Whether more than one Presente takes turns tonight. */
export const together = (t: Turns) => here(t).length > 1

/** Whether `turn` is the last one of the round. */
const lastTurn = (t: Turns) => nextAfter(t, t.turn) === -1

/** Her answers so far, to send: her sim films of earlier turns too. */
function postOf(t: Turns): TurnPost {
  const person = t.people[t.turn]!
  const of = (vote: Vote) => t.deck.filter((_, i) => t.answers[i] === vote)
  return {
    person,
    yes: [...new Set([...(t.yes[person] ?? []), ...of('yes')])],
    no: of('no'),
    like: of('like'),
    dislike: of('dislike'),
    never: of('never'),
  }
}

/** Her turn ends: the next one gets her sim films, or the round is over. */
function endTurn(t: Turns): Step {
  const post = postOf(t)
  const kept = { ...t, yes: { ...t.yes, [post.person]: post.yes } }
  const mine = t.deck.filter((_, i) => t.answers[i] === 'yes')
  const next = nextAfter(t, t.turn)
  if (t.match !== null && next === -1)
    return { turns: { ...kept, screen: 'match' }, post }
  if (mine.length === 0 || next === -1)
    return { turns: { ...kept, screen: 'more' }, post }
  return {
    turns: {
      ...kept,
      turn: next,
      deck: mine,
      answers: [],
      passed: true,
      screen: 'handoff',
    },
    post,
  }
}

/** Her answer to the card she is on. */
export function answer(t: Turns, vote: Vote): Step {
  const film = t.deck[t.answers.length]
  if (t.screen !== 'cards' || film === undefined)
    return { turns: t, post: null }
  const answered = t.answered.includes(film)
    ? t.answered
    : [...t.answered, film]
  const turns = { ...t, answers: [...t.answers, vote], answered }
  if (vote === 'yes' && lastTurn(t)) {
    const post = postOf(turns)
    return {
      turns: {
        ...turns,
        yes: { ...turns.yes, [post.person]: post.yes },
        screen: 'match',
        match: film,
      },
      post,
    }
  }
  if (turns.answers.length < turns.deck.length) return { turns, post: null }
  return endTurn(turns)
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

/** "Iara não está aqui": she skips her turn and stays out tonight. Only
 * while someone else is here. */
export function skip(t: Turns): Turns {
  if (t.screen !== 'handoff' || !together(t)) return t
  const person = t.people[t.turn]!
  const away = { ...t, away: [...t.away, person] }
  const next = nextAfter(away, t.turn)
  if (next !== -1) return { ...away, turn: next }
  // She was the last: the one before was, and said sim to this deck.
  if (t.passed && t.deck.length > 0)
    return { ...away, screen: 'match', match: t.deck[0]! }
  return { ...away, screen: 'more' }
}

/** "Continuar votando": back to the last one's deck, or the next batch
 * when it is done. */
export function keepVoting(t: Turns): Turns {
  if (t.screen !== 'match') return t
  // After a skip made the match, the deck was not hers to go on with.
  return t.answers.length < t.deck.length && !t.away.includes(t.people[t.turn]!)
    ? { ...t, screen: 'cards' }
    : { ...t, screen: 'more' }
}

/** The next batch: the films of the list nobody answered tonight, from
 * the first Presente here; none left is the end. */
export function nextRound(t: Turns, films: readonly string[]): Turns {
  const answered = new Set(t.answered)
  const fresh = films.filter((f) => !answered.has(f))
  const first = nextAfter(t, -1)
  if (fresh.length === 0 || first === -1) return { ...t, screen: 'empty' }
  return {
    ...t,
    turn: first,
    deck: fresh,
    answers: [],
    passed: false,
    match: null,
    screen: together(t) ? 'handoff' : 'cards',
  }
}
