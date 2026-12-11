import { describe, expect, test } from 'vite-plus/test'
import { refillDeck } from './deck-refill'

type F = { id: string; mine: 'yes' | 'no' | null; match?: true }
const film = (id: string, extra: Partial<F> = {}): F => ({
  id,
  mine: null,
  ...extra,
})

describe('refillDeck (#1511)', () => {
  test('a film another não took out gives its place to the next one, past her place only', () => {
    const deck = ['a', 'b', 'c', 'd'].map((id) => film(id))
    // b and c left; e and f came in, in the screen's order.
    const screen = ['a', 'e', 'd', 'f'].map((id) => film(id))

    const next = refillDeck(deck, 2, screen)

    // b was answered: it stays. c gives its place to e, the first new.
    expect(next.map((f) => f.id)).toEqual(['a', 'b', 'e', 'd'])
  })

  test('nothing changed is the same deck; a new match flag is a change', () => {
    const deck = ['a', 'b'].map((id) => film(id))
    expect(refillDeck(deck, 0, deck)).toBe(deck)

    const next = refillDeck(deck, 0, [film('a'), film('b', { match: true })])

    expect(next[1]?.match).toBe(true)
  })

  test('with no film to put in its place, the card stays', () => {
    const deck = ['a', 'b'].map((id) => film(id))

    expect(refillDeck(deck, 0, [film('a')]).map((f) => f.id)).toEqual([
      'a',
      'b',
    ])
  })

  test('a film she already voted on never comes in as a new card', () => {
    const deck = ['a', 'b'].map((id) => film(id))
    const screen = [film('a'), film('z', { mine: 'yes' }), film('y')]

    expect(refillDeck(deck, 0, screen).map((f) => f.id)).toEqual(['a', 'y'])
  })
})
