import { describe, expect, it } from 'vite-plus/test'
import {
  answer,
  asked,
  asking,
  begin,
  dealt,
  skip,
  startTurns,
  loading,
  pass,
  undo,
  undoneNo,
  unfinished,
  waitingAfter,
  type Deal,
  type TurnFilm,
  type Turns,
} from './phone-turns'
import type { Vote } from './vote-swipe'

const f = (id: string, yes: string[] = []): TurnFilm => ({ id, yes })

const deal = (
  person: string | null,
  films: TurnFilm[],
  end: Partial<Deal<TurnFilm>> = {},
): Deal<TurnFilm> => ({
  person,
  films,
  match: null,
  most: null,
  tonight: null,
  ...end,
})

/** Answers in turn, keeping the posts and the nãos saved at once. */
function play(start: Turns, votes: readonly Vote[]) {
  let turns = start
  const posts = []
  const nos: string[] = []
  for (const vote of votes) {
    const step = answer(turns, vote)
    turns = step.turns
    if (step.no) nos.push(step.no)
    if (step.post) posts.push(step.post)
  }
  return { turns, posts, nos }
}

const PEOPLE = ['bruno', 'iara']

describe('the same-phone swipe’s turns (#1482, #1530)', () => {
  it('the first turn is the Dono’s, with no hand-off; her post asks for the next one', () => {
    const first = dealt(
      startTurns(PEOPLE),
      deal('bruno', [f('tt1'), f('tt2'), f('tt3')]),
    )
    expect(first.screen).toBe('cards')
    const played = play(first, ['yes', 'no', 'yes'])
    // The hand-off to the next one shows at once, while her deck is asked
    // (#1584).
    expect(played.turns).toMatchObject({
      screen: 'handoff',
      person: 'iara',
      deck: [],
      waiting: true,
      ask: { after: 'bruno', again: false },
    })
    expect(asking(played.turns)).toBe(true)
    expect(played.posts).toEqual([
      {
        person: 'bruno',
        deck: ['tt1', 'tt2', 'tt3'],
        yes: ['tt1', 'tt3'],
        // Her não went the moment she tapped it (#1586).
        no: [],
        like: [],
        dislike: [],
        never: [],
      },
    ])
    expect(played.nos).toEqual(['tt2'])
    const next = dealt(played.turns, deal('iara', [f('tt1', ['bruno'])]))
    expect(next).toMatchObject({
      screen: 'handoff',
      person: 'iara',
      waiting: false,
    })
    expect(asking(next)).toBe(false)
  })

  it('after a turn, the hand-off never waits: Começar with her cards ready, or loading until they come (#1584)', () => {
    const first = dealt(startTurns(PEOPLE), deal('bruno', [f('tt1')]))
    const handoff = play(first, ['yes']).turns
    expect(handoff).toMatchObject({ screen: 'handoff', person: 'iara' })
    // Her cards came while the phone changed hands.
    const ready = begin(dealt(handoff, deal('iara', [f('tt1', ['bruno'])])))
    expect(ready).toMatchObject({ screen: 'cards', deck: [{ id: 'tt1' }] })
    expect(loading(ready)).toBe(false)
    // She tapped Começar first: her cards load, then show.
    const early = begin(handoff)
    expect(early.screen).toBe('cards')
    expect(loading(early)).toBe(true)
    expect(answer(early, 'yes').post).toBeNull()
    const came = dealt(early, deal('iara', [f('tt1', ['bruno'])]))
    expect(came).toMatchObject({ screen: 'cards', person: 'iara' })
    expect(loading(came)).toBe(false)
  })
})

describe('the same-phone swipe’s turns (#1482, #1530), second part', () => {
  it('the server skipped the one the hand-off named: it names whoever was dealt (#1584)', () => {
    const three = ['bruno', 'iara', 'quim']
    const first = dealt(startTurns(three), deal('bruno', [f('tt1')]))
    const handoff = play(first, ['yes']).turns
    expect(handoff.person).toBe('iara')
    const early = begin(handoff)
    expect(dealt(early, deal('quim', [f('tt1', ['bruno'])]))).toMatchObject({
      screen: 'handoff',
      person: 'quim',
    })
  })

  it('a turn that ends on a film already chosen goes to the match (#1584)', () => {
    const first = dealt(startTurns(PEOPLE), deal('bruno', [f('tt1')]))
    const handoff = play(first, ['yes']).turns
    expect(dealt(handoff, deal(null, [], { tonight: f('tt1') }))).toMatchObject(
      { screen: 'match', confirmed: true, waiting: false },
    )
  })

  it('the first turn has the hand-off unless it is the Dono’s who holds the phone (#1584)', () => {
    // The server puts the Dono first: she has nothing left, Iara starts.
    expect(dealt(startTurns(PEOPLE), deal('iara', [f('tt1')]))).toMatchObject({
      screen: 'handoff',
      person: 'iara',
    })
    expect(dealt(startTurns(PEOPLE), deal('bruno', [f('tt1')])).screen).toBe(
      'cards',
    )
  })

  it('her sim on a film every other one here said sim to is the match', () => {
    const turns = begin(
      dealt(
        { ...startTurns(PEOPLE), person: 'bruno' },
        deal('iara', [f('tt4'), f('tt3', ['bruno'])]),
      ),
    )
    const { turns: end, posts } = play(turns, ['no', 'yes'])
    expect(end).toMatchObject({ screen: 'match', film: { id: 'tt3' } })
    expect(posts.at(-1)).toMatchObject({ person: 'iara', yes: ['tt3'] })
  })

  it('alone, her first sim is the match', () => {
    const turns = dealt(
      startTurns(['bruno']),
      deal('bruno', [f('tt1'), f('tt2')]),
    )
    expect(play(turns, ['no', 'yes']).turns).toMatchObject({
      screen: 'match',
      film: { id: 'tt2' },
    })
  })
})

describe('the same-phone swipe’s turns (#1482, #1530), third part', () => {
  it('only nãos: she goes again, on a batch of 5, with no hand-off', () => {
    const turns = dealt(startTurns(PEOPLE), deal('bruno', [f('tt1')]))
    const played = play(turns, ['no'])
    expect(played.turns.ask).toEqual({
      after: 'bruno',
      again: true,
      batch: true,
    })
    // Her cards, loading: she still holds the phone.
    expect(played.turns).toMatchObject({ screen: 'cards', person: 'bruno' })
    expect(loading(played.turns)).toBe(true)
    const again = dealt(played.turns, deal('bruno', [f('tt5')]))
    expect(again).toMatchObject({ screen: 'cards', again: true })
    expect(loading(again)).toBe(false)
  })

  it('a batch with no sim either asks Nada agradou?, and her request deals a fresh turn (#1586)', () => {
    const turns = dealt(startTurns(PEOPLE), deal('bruno', [f('tt1')]))
    const batch = dealt(play(turns, ['no']).turns, deal('bruno', [f('tt5')]))
    const played = play(batch, ['like'])
    expect(played.turns.screen).toBe('ask')
    expect(played.posts.at(-1)).toMatchObject({
      person: 'bruno',
      like: ['tt5'],
    })
    expect(unfinished(played.turns)).toBe(true)

    const fresh = asked(played.turns)
    expect(fresh).toMatchObject({
      screen: 'cards',
      ask: { after: 'bruno', again: true },
    })
    expect(loading(fresh)).toBe(true)
    expect(fresh.ask.batch).toBeUndefined()
    // Her fresh turn is no batch: no sim in it brings a batch again.
    expect(dealt(fresh, deal('bruno', [f('tt8')]))).toMatchObject({
      screen: 'cards',
      again: false,
    })
  })
})

describe('same-phone swipe recovery', () => {
  it('Nada agradou? passes the turn to whoever waits after her; the last one asks (#1643)', () => {
    const turns = dealt(startTurns(PEOPLE), deal('bruno', [f('tt1')]))
    const batch = dealt(play(turns, ['no']).turns, deal('bruno', [f('tt5')]))
    const nothing = play(batch, ['no']).turns
    expect(waitingAfter(nothing)).toBe('iara')
    expect(pass(nothing)).toMatchObject({
      screen: 'handoff',
      person: 'iara',
      waiting: true,
      ask: { after: 'bruno', again: false },
    })
    // Iara is the last one here: her Nada agradou? asks for another list.
    expect(waitingAfter({ ...nothing, person: 'iara' })).toBeNull()
    expect(pass({ ...nothing, person: 'iara' }).screen).toBe('ask')
    // Who is away waits for nothing.
    expect(waitingAfter({ ...nothing, away: ['iara'] })).toBeNull()
  })

  it('Desfazer on a não names the film to take back (#1586)', () => {
    const turns = dealt(
      startTurns(PEOPLE),
      deal('bruno', [f('tt1'), f('tt2'), f('tt3')]),
    )
    const played = play(turns, ['no', 'yes'])
    expect(undoneNo(played.turns)).toBeNull()
    const back = undo(played.turns)
    expect(undoneNo(back)).toBe('tt1')
    expect(undoneNo(undo(back))).toBeNull()
  })
})

describe('the same-phone swipe’s turns (#1482, #1530), fourth part', () => {
  it('skips who is not here and asks for the next one', () => {
    const handoff = dealt(
      { ...startTurns(PEOPLE), person: 'bruno' },
      deal('iara', [f('tt1')]),
    )
    expect(skip(handoff)).toMatchObject({
      screen: 'handoff',
      person: 'bruno',
      waiting: true,
      away: ['iara'],
      ask: { after: 'iara', again: false },
    })
  })

  it('ends on the match of those here, the most sins, nothing, or a film already chosen', () => {
    const waiting = { ...startTurns<TurnFilm>(PEOPLE), person: 'bruno' }
    expect(dealt(waiting, deal(null, [], { match: f('tt2') }))).toMatchObject({
      screen: 'match',
      confirmed: false,
    })
    expect(dealt(waiting, deal(null, [], { most: f('tt2') })).screen).toBe(
      'most',
    )
    expect(dealt(waiting, deal(null, [])).screen).toBe('out')
    expect(dealt(waiting, deal(null, [], { tonight: f('tt2') }))).toMatchObject(
      { screen: 'match', confirmed: true },
    )
    expect(dealt(waiting, null).screen).toBe('closed')
    expect(unfinished(dealt(waiting, deal(null, [])))).toBe(false)
  })

  it('takes an answer back', () => {
    const turns = dealt(startTurns(PEOPLE), deal('bruno', [f('tt1'), f('tt2')]))
    const { turns: one } = play(turns, ['no'])
    expect(undo(one).answers).toEqual([])
  })
})
