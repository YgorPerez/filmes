// Which cards of a Temporada the page has (#3474), as she scrolls, asks for the earlier ones and plays.
import { episodeRanges } from '@filmes/finder/episode-ranges'
import { expect, test } from 'vite-plus/test'
import {
  earlierFrom,
  foldEarlier,
  grow,
  limitOf,
  openAt,
  openEarlier,
  reach,
} from '@filmes/finder/season-window'

const season = (length: number, playing = -1) => ({
  length,
  playing,
  ranges: episodeRanges(Array.from({ length }, (_, i) => ({ number: i + 1 }))),
})

/** The list from `place` on, once she scrolled as far as it goes. */
function scrolled(length: number, place: number) {
  const of = season(length)
  let window = openAt(of, place)
  for (let i = 0; i < 100; i++) window = grow(of, window)
  return window
}

test('a long Temporada opens on 20 cards and goes on past the end of the range', () => {
  const of = season(291)
  expect(openAt(of, 90)).toEqual({ from: 90, first: 90, end: 110 })
  expect(grow(of, openAt(of, 90)).end).toBe(130)
  expect(scrolled(291, 0).end).toBe(291)
})

test('it goes through three ranges at most, however long the Temporada is', () => {
  expect(scrolled(1180, 0).end).toBe(300)
  expect(scrolled(1180, 149).end).toBe(400)
  expect(scrolled(1180, 1150).end).toBe(1180)
  expect(limitOf(season(1180), 1000)).toBe(1180)
})

test('one of 100 has every card', () => {
  expect(openAt(season(100), 40)).toEqual({ from: 40, first: 40, end: 100 })
})

test('the earlier ones come a range at a time, and fold at once', () => {
  const of = season(291)
  let window = openAt(of, 249)
  const counts: number[] = []
  while (window.first > 0) {
    counts.push(window.first - earlierFrom(of, window))
    window = openEarlier(of, window)
  }
  expect(counts).toEqual([49, 100, 100])
  expect(foldEarlier(of, window)).toEqual({ from: 249, first: 249, end: 269 })
  expect(openEarlier(season(100), openAt(season(100), 40)).first).toBe(0)
})

test('the one playing stays among the cards as the earlier ones come and go', () => {
  const of = season(291, 160)
  const open = reach(of, openAt(of, 149))
  const before = openEarlier(of, open)
  expect(before).toEqual({ from: 149, first: 100, end: 161 })
  expect(foldEarlier(of, before)).toEqual({ from: 149, first: 149, end: 169 })
})

test('another one plays: the list has it, longer, or open at it', () => {
  // The next, just past the last card.
  expect(reach(season(291, 20), openAt(season(291), 0))).toEqual({
    from: 0,
    first: 0,
    end: 21,
  })
  // One far away, and one before the first.
  expect(reach(season(291, 240), openAt(season(291), 0)).first).toBe(240)
  expect(reach(season(291, 10), openAt(season(291), 149)).first).toBe(10)
  // One of the earlier, which folding must not take away.
  const earlier = { from: 40, first: 0, end: 100 }
  expect(reach(season(100, 5), earlier).from).toBe(5)
  // The one after the last range in a row.
  expect(
    reach(season(1180, 300), { from: 0, first: 0, end: 300 }),
  ).toMatchObject({ first: 300, end: 320 })
})
