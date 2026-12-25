import { expect, test } from 'vite-plus/test'
import {
  type PlaybackContext,
  playbackAggregates,
  playbackContextOf,
  failureLine,
  playbackOutcomeOf,
} from './playback-aggregates'

const day = 86_400_000
const phone: PlaybackContext = { device: 'phone', network: 'cellular' }

/** A store whose clock the test moves. */
function store(start = Date.UTC(2026, 10, 20)) {
  let now = start
  const aggregates = playbackAggregates(() => now)
  /** `attempts` plays of `provider`'s files on a phone on mobile data, the
   * first `played` of them reaching a first frame after `firstFrame` ms. */
  const plays = (
    provider: string,
    attempts: number,
    played: number,
    firstFrame = 2000,
    context: { device: string; network: string } = phone,
  ) => {
    for (let i = 0; i < attempts; i++)
      aggregates.record({
        provider,
        route: 'debrid',
        context: context as PlaybackContext,
        played: i < played,
        firstFrame: i < played ? firstFrame : undefined,
      })
  }
  const order = (providers: string[], context = phone) => {
    const standing = aggregates.standing(context, 'debrid')
    return providers
      .map((provider, i) => ({ provider, key: [...standing(provider), i] }))
      .sort((a, b) => {
        for (let i = 0; i < a.key.length; i++)
          if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i]
        return 0
      })
      .map((p) => p.provider)
  }
  return { aggregates, plays, order, advance: (ms: number) => (now += ms) }
}

test('the provider that played more often on comparable devices and networks comes first', () => {
  const { plays, order } = store()
  plays('torrentio', 20, 10)
  plays('brazuca', 20, 19)
  expect(order(['torrentio', 'brazuca'])).toEqual(['brazuca', 'torrentio'])
})

test('at the same success, the faster first frame comes first', () => {
  const { plays, order } = store()
  plays('torrentio', 20, 18, 6000)
  plays('brazuca', 20, 18, 1500)
  expect(order(['torrentio', 'brazuca'])).toEqual(['brazuca', 'torrentio'])
})

test('a small difference in success is no difference', () => {
  const { plays, order } = store()
  plays('torrentio', 40, 39)
  plays('brazuca', 40, 40)
  expect(order(['torrentio', 'brazuca'])).toEqual(['torrentio', 'brazuca'])
})

test('below 20 attempts a provider is sparse and stays neutral', () => {
  const { plays, order } = store()
  plays('torrentio', 19, 0)
  plays('brazuca', 19, 19)
  expect(order(['torrentio', 'brazuca'])).toEqual(['torrentio', 'brazuca'])
  // With others to compare, a sparse provider sits at the pooled rate.
  plays('mediafusion', 20, 20)
  plays('comet', 20, 0)
  expect(order(['comet', 'torrentio', 'mediafusion'])).toEqual([
    'mediafusion',
    'torrentio',
    'comet',
  ])
})

test('another device class or network type is not comparable', () => {
  const { plays, order } = store()
  plays('torrentio', 20, 0, 2000, { device: 'phone', network: 'wifi' })
  plays('brazuca', 20, 20, 2000, { device: 'phone', network: 'wifi' })
  plays('torrentio', 20, 0, 2000, { device: 'desktop', network: 'cellular' })
  plays('brazuca', 20, 20, 2000, { device: 'desktop', network: 'cellular' })
  expect(order(['torrentio', 'brazuca'])).toEqual(['torrentio', 'brazuca'])
  expect(
    order(['torrentio', 'brazuca'], { device: 'phone', network: 'wifi' }),
  ).toEqual(['brazuca', 'torrentio'])
})

test('plays older than 14 days no longer count', () => {
  const { plays, order, advance } = store()
  plays('torrentio', 20, 0)
  plays('brazuca', 20, 20)
  advance(13 * day)
  expect(order(['torrentio', 'brazuca'])).toEqual(['brazuca', 'torrentio'])
  advance(2 * day)
  expect(order(['torrentio', 'brazuca'])).toEqual(['torrentio', 'brazuca'])
})

test('only counts and timing sums are kept, never the play itself', () => {
  const { aggregates, plays } = store()
  plays('torrentio', 2, 1, 2500)
  expect(aggregates.snapshot()).toEqual([
    {
      provider: 'torrentio',
      route: 'debrid',
      device: 'phone',
      network: 'cellular',
      day: Date.UTC(2026, 10, 20) / day,
      attempts: 2,
      played: 1,
      firstFrameTotal: 2500,
    },
  ])
})

test('a report or a context out of the coarse categories is refused', () => {
  const report = {
    provider: 'torrentio',
    route: 'debrid',
    context: { device: 'phone', network: 'wifi' },
    played: true,
    firstFrame: 1234.6,
  }
  expect(playbackOutcomeOf(report)).toEqual({ ...report, firstFrame: 1235 })
  expect(playbackOutcomeOf({ ...report, played: false })).toEqual({
    ...report,
    played: false,
    firstFrame: undefined,
  })
  for (const wrong of [
    { provider: 'https://torrentio.test/abc' },
    { provider: 'Torrentio' },
    { route: 'vpn' },
    { context: { device: 'Pixel 9', network: 'wifi' } },
    { context: { device: 'phone', network: '192.168.0.1' } },
    { context: undefined },
    { played: 'yes' },
    { firstFrame: -1 },
    { firstFrame: 10 * 60_000 },
  ])
    expect(playbackOutcomeOf({ ...report, ...wrong })).toBeUndefined()
  expect(playbackContextOf({ device: 'tv', network: 'wired' })).toEqual({
    device: 'tv',
    network: 'wired',
  })
  expect(playbackContextOf({ device: 'tv' })).toBeUndefined()
  expect(playbackContextOf('phone')).toBeUndefined()
})

test('why a file failed reaches the log with nothing of the file', () => {
  const report = {
    provider: 'torrentio',
    route: 'debrid',
    context: { device: 'phone', network: 'wifi' },
    played: false,
    reason: 'media_io_bad_http_status',
    status: 503,
    failedAfter: 9000,
  }
  const line = (more: object) =>
    failureLine(playbackOutcomeOf({ ...report, ...more })!)
  expect(line({})).toBe(
    'playback: phone wifi debrid torrentio failed after 9000ms: media_io_bad_http_status 503',
  )
  expect(line({ status: undefined })).toBe(
    'playback: phone wifi debrid torrentio failed after 9000ms: media_io_bad_http_status',
  )
  // An app from before says no reason, and what is no reason is not written.
  for (const wrong of [
    { reason: undefined },
    { reason: 'media_x\nhttps://host.test/film.mkv' },
    { failedAfter: -1 },
  ])
    expect(line(wrong)).toBeUndefined()
})

test('the store stays bounded however many providers report', () => {
  const { aggregates } = store()
  for (let i = 0; i < 100; i++)
    aggregates.record({
      provider: 'addon' + i,
      route: 'torrent',
      context: phone,
      played: true,
      firstFrame: 1000,
    })
  expect(
    new Set(aggregates.snapshot().map((r) => r.provider)).size,
  ).toBeLessThanOrEqual(16)
})
