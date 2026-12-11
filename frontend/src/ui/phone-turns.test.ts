import { describe, expect, it } from 'vite-plus/test'
import {
  answer,
  begin,
  nextTurn,
  skip,
  startTurns,
  undo,
  type Turns,
} from './phone-turns'
import type { Vote } from './vote-swipe'

const FILMS = ['tt1', 'tt2', 'tt3']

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

describe('the same-phone swipe’s turns (#1482, #1511)', () => {
  it('everyone votes on the same N films, and the first one everyone said sim to is the match', () => {
    const first = play(startTurns(['bruno', 'iara'], FILMS), [
      'yes',
      'no',
      'yes',
    ])
    expect(first.turns.screen).toBe('more')
    expect(first.posts).toEqual([
      {
        person: 'bruno',
        yes: ['tt1', 'tt3'],
        no: ['tt2'],
        like: [],
        dislike: [],
        never: [],
      },
    ])
    // Bruno's não took tt2 out: Iara's deck has tt4 in its place.
    const next = nextTurn(first.turns, ['tt1', 'tt4', 'tt3'])
    expect(next).toMatchObject({
      screen: 'handoff',
      turn: 1,
      deck: ['tt1', 'tt4', 'tt3'],
    })
    const second = play(begin(next), ['no', 'yes', 'yes'])
    expect(second.turns).toMatchObject({ screen: 'match', match: 'tt3' })
    expect(second.posts.at(-1)).toMatchObject({
      person: 'iara',
      yes: ['tt4', 'tt3'],
      no: ['tt1'],
    })
  })

  it('alone, her first sim is the match', () => {
    const { turns } = play(startTurns(['bruno'], FILMS), ['no', 'yes'])
    expect(turns).toMatchObject({ screen: 'match', match: 'tt2' })
  })

  it('with no match once the last one is done, the voting is over', () => {
    const first = play(startTurns(['bruno', 'iara'], FILMS), [
      'yes',
      'no',
      'no',
    ])
    const second = play(begin(nextTurn(first.turns, FILMS)), [
      'no',
      'no',
      'yes',
    ])
    expect(second.turns.screen).toBe('empty')
    expect(second.posts).toHaveLength(1)
    expect(nextTurn(first.turns, []).screen).toBe('empty')
  })

  it('skips who is not here: with the last one away, the film everyone here said sim to is the match', () => {
    const first = play(startTurns(['bruno', 'iara', 'teo'], FILMS), [
      'no',
      'yes',
      'no',
    ])
    const handoff = nextTurn(first.turns, FILMS)
    const skipped = skip(handoff)
    expect(skipped).toMatchObject({
      screen: 'handoff',
      turn: 2,
      away: ['iara'],
    })
    expect(skip(skipped)).toMatchObject({ screen: 'match', match: 'tt2' })
  })

  it('with the last one away and no film everyone here said sim to, the voting is over', () => {
    const first = play(startTurns(['bruno', 'iara'], FILMS), ['no', 'no', 'no'])
    expect(skip(nextTurn(first.turns, FILMS)).screen).toBe('empty')
  })

  it('takes an answer back', () => {
    const { turns } = play(startTurns(['bruno', 'iara'], FILMS), ['no'])
    expect(undo(turns).answers).toEqual([])
  })
})
