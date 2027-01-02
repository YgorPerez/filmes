// @vitest-environment happy-dom
// Ten minutes on a network that begins slow and gets better, against what the
// same plays cost before the shared slow change came to TVs (#6252, measured at
// fcf2ab627): what a file brought on the slow network says nothing of it later.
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
  DEVICES,
  plays,
  recovery,
  type Session,
} from './slow-sessions.fixture'

/** In seconds. A play stands longer than before only under this, but for those
 * of `LONGER`. */
const LONGER_S = 30
/** 8: two of the copies break, and the one that plays is below the quality: the
 * better ones have their turn first. */
const LONGER: Partial<Record<Device, number[]>> = {
  'Chromecast, two decoders': [8],
}

/** How long each play stood before, in seconds, by its seed. */
const STOOD: Record<Device, number[]> = {
  'TV browser, two decoders': [
    4.9, 1, 4.2, 140.1, 1, 14.9, 130, 40.4, 26.9, 82, 4.6, 13.8, 69.7, 1, 42.2,
    3.9, 4.8, 44.2, 7.4, 1, 103.9, 10, 10, 177.6, 12.1, 1, 186.2, 19.7, 21.5,
    30.4, 18, 42.4, 12, 55.6, 3.9, 1, 14.4, 1.2, 44.5, 5.8,
  ],
  'TV browser, one decoder': [
    14.8, 2.9, 1.7, 138.4, 1, 12.8, 127.3, 35.4, 24.8, 77.8, 33.8, 10, 66.7, 1,
    40.2, 6.7, 64.8, 53.5, 5.2, 1, 101.4, 7.3, 7.3, 188.5, 10.2, 8.5, 189.3,
    17.9, 34.2, 4.5, 27.2, 40.2, 10.2, 50.2, 128.7, 1, 17.5, 89, 40.2, 2.9,
  ],
  'Chromecast, two decoders': [
    2.8, 1, 1.7, 6.5, 1, 11.8, 2, 4.6, 5.2, 9.2, 5, 5, 492.6, 1, 5.2, 5.7, 5.2,
    5.2, 5, 1, 5.9, 543.6, 379.1, 4.9, 7.1, 1, 3.9, 147.3, 21.5, 5.2, 532.9,
    39.2, 9.2, 5.2, 2.5, 1, 5, 1.9, 38.2, 2.9,
  ],
  'Chromecast, one decoder': [
    2.8, 1, 1.7, 138.4, 1, 12.8, 127.3, 35.4, 5.2, 77.8, 5, 5, 66.7, 1, 5.2,
    6.7, 5.2, 5.2, 5.2, 1, 6.1, 7.3, 7.3, 4.9, 10.2, 1, 3.9, 17.9, 22.1, 5.2,
    532.8, 40.2, 10.2, 50.2, 2.5, 1, 5, 89, 40.2, 2.9,
  ],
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

test.each(Object.entries(STOOD) as [Device, number[]][])(
  '%s: a play that began on a slow network recovers with it',
  async (device, before) => {
    const now: number[] = []
    for (const [i] of before.entries())
      now.push((await plays(recovery(i + 1), device)).stood)
    const longer = now.flatMap((stood, i) =>
      stood > before[i]! + LONGER_S ? [i + 1] : [],
    )
    expect(longer).toEqual(LONGER[device] ?? [])
    expect(sum(now)).toBeLessThan(sum(before) * 0.5)
  },
  60_000,
)

const ALL = Object.keys(DEVICES) as Device[]
/** The network for each part of the play, as seconds and Mb/s. */
const brings = (...parts: [number, number][]) =>
  parts.flatMap(([lasts, sends]) =>
    Array.from({ length: lasts / 5 }, () => sends),
  )
const given = (
  files: [
    height: number,
    sends: number,
    link?: number,
    fault?: 'breaks' | undefined,
  ][],
  ...parts: [number, number][]
): Session => ({
  files: files.map(([height, sends, link = 0.5, fault]) => ({
    height,
    sends,
    link,
    fault,
  })),
  network: brings(...parts),
  lasts: sum(parts.map(([lasts]) => lasts)),
  acts: new Map(),
  kind: 'wifi',
  good: Infinity,
  shows: 'nothing',
  dubbed: false,
  steals: true,
  held: 5,
})

describe.each(ALL)('%s: the files of before', (device) => {
  test('the first one comes back once the network is another', async () => {
    const network = [
      [45, 4],
      [255, 20],
    ] as [number, number][]
    const of = given(
      [
        [1080, 40],
        [720, 3],
      ],
      ...network,
    )
    const { on, stood } = await plays(of, device)
    expect(on).toBe('aba')
    expect(stood).toBeLessThan(50)
  })

  test('a file below the quality has its turn after the better ones', async () => {
    const of = given(
      [
        [1080, 6],
        [1080, 5],
        [720, 3],
        [480, 40],
      ],
      [600, 20],
    )
    expect((await plays(of, device)).on.at(-1)).toBe('d')
  })

  test('a film that plays well stays after one long stop', async () => {
    const of = given(
      [
        [1080, 40],
        [720, 40],
      ],
      [45, 4],
      [150, 40],
      [70, 0],
      [200, 40],
    )
    const { on, stood } = await plays(of, device)
    expect(stood).toBeGreaterThan(8)
    expect(on).toBe('ab')
  })

  test('on a network that stays slow the turns are few', async () => {
    const of = given(
      [
        [1080, 40],
        [720, 40],
      ],
      [3600, 1],
    )
    const { changes, openings } = await plays(of, device)
    expect(changes).toBeLessThanOrEqual(15)
    expect(openings).toBeLessThanOrEqual(24)
  })
})

test('a better file whose link was asked for plays after the smaller one breaks (#6253)', async () => {
  const of = given(
    [
      [1080, 3],
      [1080, 6, 8],
      [720, 3, 8, 'breaks'],
      [1080, 12, 14],
    ],
    [45, 1],
    [60, 20],
    [15, 8],
    [60, 8],
    [30, 20],
    [60, 8],
    [60, 20],
    [15, 3],
    [30, 1],
    [15, 20],
    [15, 1],
  )
  const { on, stood } = await plays(of, 'Chromecast, one decoder')
  expect(on).toBe('abcd')
  expect(stood).toBeLessThan(50)
})

test('a smaller file that played well has its turn as the others do (#6253)', async () => {
  const of = given(
    [
      [1080, 6],
      [1080, 5, 0],
      [720, 12],
    ],
    [30, 20],
    [75, 3],
    [60, 5],
    [45, 20],
    [60, 20],
    [30, 3],
    [15, 8],
    [60, 8],
    [15, 1],
    [60, 20],
  )
  of.held = 20
  const { on, stood } = await plays(of, 'Chromecast, one decoder')
  expect(on).toBe('abcabac')
  expect(stood).toBeLessThan(70)
})
