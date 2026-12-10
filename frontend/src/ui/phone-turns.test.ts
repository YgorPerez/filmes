import { describe, expect, it } from 'vite-plus/test'
import {
  answer,
  begin,
  keepVoting,
  nextRound,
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

describe('the same-phone swipe’s turns (#1482)', () => {
  it('passes only the first one’s sim films, and the last one’s first sim is the match', () => {
    const first = play(startTurns(['bruno', 'iara'], FILMS), [
      'yes',
      'no',
      'yes',
    ])
    expect(first.turns.screen).toBe('handoff')
    expect(first.turns.deck).toEqual(['tt1', 'tt3'])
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
    const second = play(begin(first.turns), ['no', 'yes'])
    expect(second.turns.screen).toBe('match')
    expect(second.turns.match).toBe('tt3')
    expect(second.posts[0]).toMatchObject({
      person: 'iara',
      yes: ['tt3'],
      no: ['tt1'],
    })
  })

  it('alone, her first sim is the match', () => {
    const { turns } = play(startTurns(['bruno'], FILMS), ['no', 'yes'])
    expect(turns).toMatchObject({ screen: 'match', match: 'tt2' })
  })

  it('asks for the next batch when nobody matched, without what was answered', () => {
    const { turns, posts } = play(startTurns(['bruno', 'iara'], FILMS), [
      'no',
      'no',
      'no',
    ])
    expect(turns.screen).toBe('more')
    expect(posts).toHaveLength(1)
    const again = nextRound(turns, ['tt2', 'tt4', 'tt5'])
    expect(again).toMatchObject({
      screen: 'handoff',
      turn: 0,
      deck: ['tt4', 'tt5'],
    })
    expect(nextRound(turns, FILMS).screen).toBe('empty')
  })

  it('skips who is not here: the one before is the last, and her first sim the match', () => {
    const first = play(startTurns(['bruno', 'iara', 'teo'], FILMS), [
      'yes',
      'yes',
      'no',
    ])
    const skipped = skip(first.turns)
    expect(skipped).toMatchObject({
      screen: 'handoff',
      turn: 2,
      away: ['iara'],
    })
    expect(skip(skipped)).toMatchObject({ screen: 'match', match: 'tt1' })
    expect(keepVoting(skip(skipped)).screen).toBe('more')
  })

  it('keeps voting after a match, and sends her sim films again', () => {
    const { turns } = play(startTurns(['bruno'], FILMS), ['yes'])
    const on = play(keepVoting(turns), ['yes'])
    expect(on.turns).toMatchObject({ screen: 'match', match: 'tt2' })
    const done = play(keepVoting(on.turns), ['no'])
    expect(done.posts.at(-1)).toMatchObject({
      yes: ['tt1', 'tt2'],
      no: ['tt3'],
    })
    expect(done.turns).toMatchObject({ screen: 'match', match: 'tt2' })
  })

  it('takes an answer back', () => {
    const { turns } = play(startTurns(['bruno', 'iara'], FILMS), ['no'])
    expect(undo(turns).answers).toEqual([])
  })
})
