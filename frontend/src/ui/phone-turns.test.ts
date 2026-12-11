import { describe, expect, it } from 'vite-plus/test'
import {
  answer,
  begin,
  dealt,
  skip,
  startTurns,
  undo,
  unfinished,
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

/** Answers in turn, keeping the posts. */
function play(start: Turns, votes: readonly Vote[]) {
  let turns = start
  const posts = []
  for (const vote of votes) {
    const step = answer(turns, vote)
    turns = step.turns
    if (step.post) posts.push(step.post)
  }
  return { turns, posts }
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
    expect(played.turns).toMatchObject({
      screen: 'deal',
      ask: { after: 'bruno', again: false },
    })
    expect(played.posts).toEqual([
      {
        person: 'bruno',
        deck: ['tt1', 'tt2', 'tt3'],
        yes: ['tt1', 'tt3'],
        no: ['tt2'],
        like: [],
        dislike: [],
        never: [],
      },
    ])
    const next = dealt(played.turns, deal('iara', [f('tt1', ['bruno'])]))
    expect(next).toMatchObject({ screen: 'handoff', person: 'iara' })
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

  it('only nãos: she goes again, on more films, with no hand-off', () => {
    const turns = dealt(startTurns(PEOPLE), deal('bruno', [f('tt1')]))
    const played = play(turns, ['no'])
    expect(played.turns.ask).toEqual({ after: 'bruno', again: true })
    const again = dealt(played.turns, deal('bruno', [f('tt5')]))
    expect(again).toMatchObject({ screen: 'cards', again: true })
  })

  it('skips who is not here and asks for the next one', () => {
    const handoff = dealt(
      { ...startTurns(PEOPLE), person: 'bruno' },
      deal('iara', [f('tt1')]),
    )
    expect(skip(handoff)).toMatchObject({
      screen: 'deal',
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
