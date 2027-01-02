// @vitest-environment happy-dom
// What she picks by hand on a Chromecast, over plays whose network falls and
// recovers (#6253): the file or the quality stays until the film stops, and comes
// back as the film moves. A TV browser has no such picks.
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from 'vite-plus/test'
import {
  type Device,
  picks,
  plays,
  type Result,
  type Session,
} from './slow-sessions.fixture'

/** How long each play stood at 79bfe28fc, in seconds, by its seed. */
const STOOD: Partial<Record<Device, number[]>> = {
  'Chromecast, two decoders': [
    50.9, 22.1, 1.5, 1, 16.8, 1.5, 1.5, 2.1, 18.9, 17, 24.9, 24, 1, 15.7, 10.4,
    33.3, 1, 1, 59.1, 1.5, 46.8, 18.6, 1.5, 1.6, 36, 1, 7.8, 24.3, 39.5, 17.3,
    31.8, 17.2, 15.3, 15.1, 1, 2, 30, 36.9, 57.4, 48, 8.1, 28.1, 23.2, 5.6,
    12.5, 26.9, 32.3, 37.6, 1.5, 57.4, 115.8, 23.1, 58.5, 25.4, 33.1, 1.5, 96.4,
    10.6, 1.5, 1, 47.1, 1.5, 1.5, 30.1, 12.8, 56.2, 25.7, 14.8, 1.5, 24.6, 1.5,
    30.3, 76, 1.5, 21.1, 1.5, 12.3, 29.8, 15.1, 56.1,
  ],
  'Chromecast, one decoder': [
    47.4, 28.3, 1.5, 1, 11.1, 1.5, 5, 1, 25.9, 17, 14.4, 25, 1, 9, 6, 34.6, 1,
    1, 50.9, 1.5, 48.4, 14.6, 1.5, 6, 34.9, 1, 3.9, 23.9, 39.5, 14.2, 30, 14.1,
    13.4, 14.1, 1, 2, 30, 33.8, 55.8, 48, 17, 31.2, 23.2, 4.8, 9.3, 23.1, 28.3,
    45.2, 1.5, 69.5, 113.2, 19.4, 57.9, 24.4, 28.4, 1.5, 84.1, 5.2, 1.5, 1,
    45.2, 1.5, 1.5, 30.1, 12.8, 54, 25.4, 11.6, 1.5, 14.2, 1.5, 34.1, 74, 1.5,
    20.6, 1.5, 12.2, 28.4, 32.1, 55.3,
  ],
}
/** Plays that end on what she picked. Before: 45 and 56. */
const HERS: Partial<Record<Device, number>> = {
  'Chromecast, two decoders': 61,
  'Chromecast, one decoder': 54,
}
/** Openings in one play. Before: up to 11. */
const MOST = 12
/** In seconds. Only the plays of `LONGER` stand longer than before by more. */
const LONGER_S = 5
/** Each went back to what she picked, or kept it until the stop, and the network
 * fell again under that heavier file. */
const LONGER: Partial<Record<Device, number[]>> = {
  'Chromecast, two decoders': [14, 16, 25, 33, 48, 64, 72, 75],
  'Chromecast, one decoder': [],
}

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(HTMLMediaElement, { HAVE_FUTURE_DATA: 3, NETWORK_IDLE: 1 })
  const { prototype } = HTMLVideoElement
  vi.spyOn(prototype, 'clientWidth', 'get').mockReturnValue(1920)
  vi.spyOn(prototype, 'clientHeight', 'get').mockReturnValue(1080)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const sum = (all: readonly number[]) => all.reduce((a, b) => a + b, 0)
const ALL = Object.keys(STOOD) as Device[]

describe.each(ALL)('%s', (device) => {
  test('a play with picks stands no longer than before, and ends on them more often', async () => {
    const before = STOOD[device]!
    const all: Result[] = []
    for (const [i] of before.entries())
      all.push(await plays(picks(i + 1), device))
    const longer = all.flatMap(({ stood }, i) =>
      stood > before[i]! + LONGER_S ? [i + 1] : [],
    )
    expect(longer).toEqual(LONGER[device])
    expect(sum(all.map(({ stood }) => stood))).toBeLessThan(sum(before) * 1.05)
    expect(all.every(({ hers }) => hers !== undefined)).toBe(true)
    // With proof at hand too, it stays until the film stops.
    expect(sum(all.map(({ over }) => over))).toBe(0)
    const kept = all.filter(({ hers }) => hers).length
    expect(kept).toBeGreaterThanOrEqual(HERS[device]!)
    expect(
      Math.max(...all.map(({ openings }) => openings)),
    ).toBeLessThanOrEqual(MOST)
  }, 30_000)
})

/** Seconds of the network, and how much it brings of a film. */
const brings = (...parts: [number, number][]) =>
  parts.flatMap(([seconds, much]) =>
    Array.from({ length: seconds / 5 }, () => much),
  )
const scene = {
  kind: 'wifi',
  good: Infinity,
  shows: 'aligned',
  dubbed: false,
  steals: true,
  held: 20,
  ceiling: 1080,
} as const

/** A network that carries nothing for a while, and no link opens in it. */
function* deadNetworks(): Generator<[string, number, Session]> {
  for (const lows of [[720], [720, 720], [720, 480]])
    for (const dead of [60, 120, 150, 200])
      for (const good of [Infinity, 20])
        for (const shows of ['aligned', 'nothing'] as const)
          for (const link of [0.5, 3])
            yield [
              [lows, dead, good, shows, link].join(' '),
              dead,
              {
                ...scene,
                good,
                shows,
                dies: true,
                files: [1080, 1080, ...lows].map((height) => ({
                  height,
                  sends: 40,
                  link,
                })),
                network: brings([60, 40], [dead, 0], [300, 40]),
                lasts: 360 + dead,
                acts: new Map([[10, { quality: 720 }]]),
              },
            ]
}

describe.each(ALL)('%s, by scenes', (device) => {
  // Before, with two decoders 72 of these 96 plays ended above it, and with one, 56.
  test('a network that dies leaves the film in the quality she picked, or under it', async () => {
    const wrong: string[] = []
    for (const [name, dead, of] of deadNetworks()) {
      const { on, over, stood } = await plays(of, device)
      // The two files of 1080p are `a` and `b`.
      if (over > 5 || on.at(-1)! < 'c' || stood > dead) wrong.push(name)
    }
    expect(wrong).toEqual([])
  }, 30_000)

  test('a picked file that breaks each time it comes back leaves the film on a good one', async () => {
    const files = [
      { height: 1080, sends: 40, link: 0.5 },
      { height: 1080, sends: 40, link: 0.5, fault: 'breaks' as const },
      { height: 720, sends: 40, link: 0.5 },
    ]
    const network = brings([600, 40])
    const acts = new Map([[10, { source: 2 }]])
    const { on, stood } = await plays(
      { ...scene, files, network, lasts: 600, acts },
      device,
    )
    expect(stood).toBeLessThan(10)
    // With one decoder nothing proves a better one, and it stays where it is.
    expect(on.at(-1)).toBe(device.endsWith('two decoders') ? 'a' : 'c')
  })
})
