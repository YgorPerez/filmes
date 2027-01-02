// @vitest-environment happy-dom
// What she picks by hand on the site, over plays whose network falls and recovers
// (#6253): the file or the quality stays until the film stops, and comes back as
// the film moves.
import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { picks, type Session } from './tv-page/slow-sessions.fixture'
import { type Browser, watches } from './web-picks.fixture'

/** How long each play stood at 79bfe28fc, in seconds, by its seed. A phone that
 * tells its network plays as a computer does. */
const STOOD: Partial<Record<Browser, number[]>> = {
  computer: [
    52.9, 37.6, 0, 0, 13.9, 0, 4.6, 0, 29.5, 14.8, 20.5, 64.2, 0, 36.6, 6.5,
    79.9, 0, 0, 54.7, 0, 53.9, 58.4, 0, 5.5, 40.3, 0, 3, 27.6, 35.4, 42.8, 29.1,
    15, 13.9, 38.1, 0, 0, 27.6, 44.6, 58.6, 47, 19, 24.4, 21.3, 47.8, 9.6, 26.1,
    35.6, 48.8, 0, 73, 498.9, 26.9, 56.9, 27.4, 26.3, 0, 118.8, 4.9, 0, 0, 43.8,
    0, 0, 28.4, 10.2, 52.5, 338.2, 16.2, 0, 20.4, 0, 37.4, 81.9, 0, 18.1, 0,
    15.2, 25.5, 11.6, 54.9,
  ],
  'phone with no network type': [
    52.9, 37.6, 0, 0, 13.9, 0, 4.6, 0, 29.5, 14.8, 20.5, 64.2, 0, 36.6, 6.5,
    79.9, 0, 0, 54.7, 0, 53.9, 58.4, 0, 5.5, 40.3, 0, 3, 27.6, 35.4, 42.8, 29.1,
    15, 14.5, 38.1, 0, 0, 27.6, 44.6, 58.6, 47, 19, 24.4, 21.3, 47.8, 9.6, 26.1,
    35.6, 48.8, 0, 73, 498.9, 26.9, 56.9, 27.4, 26.3, 0, 118.8, 4.9, 0, 0, 43.8,
    0, 0, 28.4, 10.2, 52.5, 27.7, 16.2, 0, 20.4, 0, 37.4, 81.9, 0, 38.6, 0,
    15.2, 25.5, 11.6, 54.9,
  ],
}
/** Plays that end on what she picked. Before: 53 on both. With no network type
 * nothing is compared, so a film that left it does not go back as it moves. */
const HERS: Partial<Record<Browser, number>> = {
  computer: 58,
  'phone with no network type': 36,
}
/** Openings in one play. Before: up to 7, with a film that stood for longer. */
const MOST = 11
/** In seconds. Only the plays of `LONGER` stand longer than before by more. */
const LONGER_S = 5
/** Each kept what she picked until the stop, or went back to it, and the network
 * fell again under that heavier file. */
const LONGER: Partial<Record<Browser, number[]>> = {
  computer: [25, 39, 42, 55, 75],
  'phone with no network type': [39, 42, 55],
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockReturnValue()
  Object.assign(HTMLMediaElement, {
    HAVE_METADATA: 1,
    HAVE_FUTURE_DATA: 3,
    NETWORK_IDLE: 1,
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const sum = (all: readonly number[]) => all.reduce((a, b) => a + b, 0)

test.each(Object.keys(STOOD) as Browser[])(
  'on a %s, a play with picks stands for less than before and never leaves them early',
  async (browser) => {
    const before = STOOD[browser]!
    const all: Awaited<ReturnType<typeof watches>>[] = []
    for (const [i] of before.entries())
      all.push(await watches(picks(i + 1), browser))
    const longer = all.flatMap(({ stood }, i) =>
      stood > before[i]! + LONGER_S ? [i + 1] : [],
    )
    expect(longer).toEqual(LONGER[browser])
    expect(sum(all.map(({ stood }) => stood))).toBeLessThan(sum(before) * 0.65)
    expect(all.filter(({ failed }) => failed)).toEqual([])
    // With proof at hand too, it stays until the film stops.
    expect(sum(all.map(({ over }) => over))).toBe(0)
    const kept = all.filter(({ hers }) => hers).length
    expect(kept).toBeGreaterThanOrEqual(HERS[browser]!)
    expect(
      Math.max(...all.map(({ openings }) => openings)),
    ).toBeLessThanOrEqual(MOST)
  },
  60_000,
)

/** Five minutes: the network falls after 40 s, and is good again at 140 s. */
const falls = (
  acts: [number, { source: number } | { quality: number }][],
  more: Partial<Session> = {},
): Session => ({
  files: [1080, 1080, 720].map((height) => ({ height, sends: 40, link: 0.5 })),
  network: Array.from({ length: 60 }, (_, i) => (i >= 8 && i < 28 ? 1 : 40)),
  kind: 'wifi',
  good: Infinity,
  shows: 'aligned',
  dubbed: false,
  steals: false,
  held: 20,
  acts: new Map(acts),
  lasts: 300,
  ...more,
})
const FILE = { source: 2 }

test.each([
  ['the file', [[10, FILE]], 'abcb'],
  [
    'the file, then a quality',
    [
      [10, FILE],
      [20, { quality: 1080 }],
    ],
    'abaca',
  ],
  [
    'a quality, then the file',
    [
      [10, { quality: 1080 }],
      [20, FILE],
    ],
    'abcb',
  ],
  [
    'another file while it is away',
    [
      [10, FILE],
      [120, { source: 1 }],
    ],
    'abcaca',
  ],
] as [string, Parameters<typeof falls>[0], string][])(
  'after a stop, it comes back to %s',
  async (_, acts, on) => {
    const play = await watches(falls(acts), 'computer')
    expect(play).toMatchObject({ on, hers: true, over: 0, failed: false })
  },
)

test('on a network that she pays for, the smaller file stays', async () => {
  const given = falls([[10, FILE]], { kind: 'cellular' })
  const play = await watches(given, 'computer')
  expect(play).toMatchObject({ on: 'abc', hers: false, over: 0 })
})

test('never goes above the quality that she picked', async () => {
  const play = await watches(falls([[10, { quality: 720 }]]), 'computer')
  expect(play).toMatchObject({ height: 720, over: 0, hers: true })
})
