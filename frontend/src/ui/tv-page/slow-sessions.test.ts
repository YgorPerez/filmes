// @vitest-environment happy-dom
// Thirty drawn plays on each device, against what the same ones cost before the
// shared slow change came to TVs (#6252, measured at fcf2ab627).
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { type Device, plays, session } from './slow-sessions.fixture'

/** In seconds. Under this, one more or one less short stop. */
const NOISE_S = 4

/** `longer`: the drawn plays that stand longer than before, each with why. */
const BEFORE: Record<
  Device,
  { stood: number; openings: number; read: number; longer: number[] }
> = {
  // 13: every other file is slower still, and the best one comes back.
  // 18: a jump back lands on film that only the file left had read.
  'TV browser, two decoders': {
    stood: 512,
    openings: 112,
    read: 3881,
    longer: [13, 18],
  },
  'TV browser, one decoder': {
    stood: 963,
    openings: 110,
    read: 3226,
    longer: [13],
  },
  // 8: the copy that got ready has no sound, and another takes its place.
  // 12 and 26: a copy reads beside the film, on a network with room for one.
  'Chromecast, two decoders': {
    stood: 685,
    openings: 86,
    read: 3203,
    longer: [8, 12, 26],
  },
  // 10: the other file breaks, and the slow one comes back.
  'Chromecast, one decoder': {
    stood: 773,
    openings: 93,
    read: 3242,
    longer: [10],
  },
}

/** How long each play stood before, in seconds, by its seed. */
const STOOD: Record<Device, number[]> = {
  'TV browser, two decoders': [
    9, 1, 10.9, 1, 6.5, 1, 7, 22.4, 10.4, 27.1, 36.2, 23.8, 12.1, 14.2, 13.4,
    16.6, 3.6, 35.2, 1, 16.3, 103, 3, 2.4, 1, 1, 18.1, 8.7, 65.6, 33.8, 6.5,
  ],
  'TV browser, one decoder': [
    44.6, 45.2, 27.9, 43.8, 64.8, 1, 17.9, 63.2, 12.8, 27.1, 35.5, 22.9, 14.8,
    27.7, 75.5, 17.9, 2.4, 78.5, 1, 16.2, 66, 3, 43.9, 37.4, 1, 14.8, 33.3,
    65.2, 32.8, 24.9,
  ],
  'Chromecast, two decoders': [
    9.4, 45.2, 26.6, 42.4, 26.5, 1, 17.9, 9, 5, 33, 35.3, 8.9, 30.8, 13.8, 68.7,
    16.6, 2.4, 44.2, 1, 2.3, 96.5, 3, 1.9, 3.7, 1, 5.8, 16.7, 78.3, 32.1, 6,
  ],
  'Chromecast, one decoder': [
    44.6, 45.2, 26.6, 42.4, 64.8, 1, 17.9, 9, 1.9, 27.1, 35.5, 8.9, 31.2, 13.8,
    68.7, 16.6, 2.4, 7.4, 1, 2.3, 96.5, 3, 43.9, 37.4, 1, 2.3, 16.7, 65.2, 32.1,
    6.2,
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

// `plays` fails when two videos are heard at once.
test.each(Object.entries(BEFORE) as [Device, (typeof BEFORE)[Device]][])(
  '%s: drawn plays stand less than before, for a cost that is bounded',
  async (device, before) => {
    const total = { stood: 0, openings: 0, read: 0 }
    const longer: number[] = []
    for (const [i, stood] of STOOD[device].entries()) {
      const seed = i + 1
      const now = await plays(session(seed), device)
      total.stood += now.stood
      total.openings += now.openings
      total.read += now.read
      if (now.stood > stood + NOISE_S) longer.push(seed)
    }
    expect(longer).toEqual(before.longer)
    expect(total.stood).toBeLessThan(before.stood * 0.92)
    expect(total.openings).toBeLessThanOrEqual(before.openings * 1.75)
    expect(total.read).toBeLessThanOrEqual(before.read * 1.25)
  },
  60_000,
)
