// Started by TestEpisodeHLS against the actual loopback gate and packager.
import assert from 'node:assert/strict'
import { openEpisode, findLocalService } from '../finder/local-service.ts'
import { followEpisode } from '../finder/media-reading.ts'

const base = process.argv[2]
const request = (url, init) =>
  fetch(new URL(new URL(url).pathname, base), {
    ...init,
    headers: { ...init?.headers, Origin: 'https://finder.temestudo.cloud' },
  })
const service = await findLocalService(request)
const signal = new AbortController().signal
const source = await openEpisode(
  service,
  {
    url: 'https://example.invalid/show.mkv',
    episode: 'ep1',
    language: 'en',
    session: '0123456789abcdef0123456789abcdef',
    ceiling: 1080,
  },
  signal,
  () => assert.fail('unexpected fallback'),
  request,
)
assert.ok(source)
const manifest = await (await request(source.url)).text()
const levels = Array.from(
  manifest.matchAll(
    /BANDWIDTH=(\d+),RESOLUTION=\d+x(\d+),CODECS="([^,]+),[^"]+",AUDIO="([^"]+)"\n([^\n]+)/g,
  ),
  ([, bitrate, height, videoCodec, group, path]) => ({
    bitrate: +bitrate,
    height: +height,
    videoCodec,
    audioGroups: [group],
    uri: new URL(path, source.url).href,
  }),
)
const [, groupId, lang, path] = manifest.match(
  /GROUP-ID="([^"]+)".*LANGUAGE="([^"]+)".*URI="([^"]+)"/,
)
const media = Object.assign(new EventTarget(), {
  currentTime: 2,
  duration: 32,
  paused: false,
  readyState: 4,
  buffered: { length: 1, start: () => 0, end: () => 24 },
})
const engine = {
  media,
  levels,
  firstAutoLevel: 0,
  currentLevel: 0,
  autoLevelCapping: -1,
  bandwidthEstimate: 9_000_000,
  audioTrack: 0,
  audioTracks: [{ groupId, lang, url: new URL(path, source.url).href }],
  removeLevel(i) {
    levels.splice(i, 1)
  },
}
const stop = followEpisode(
  engine,
  'ep1',
  ['en'],
  source.episodeRenditions,
  1080,
)
assert.equal(engine.autoLevelCapping, 0)
async function readFragment(url, index) {
  const playlist = await (await request(url)).text()
  const name = playlist.split('\n').filter((line) => line.endsWith('.ts'))[
    index
  ]
  const result = await request(new URL(name, url))
  assert.equal(result.status, 200)
  assert.ok((await result.arrayBuffer()).byteLength > 188)
  return name
}
assert.equal(
  await readFragment(levels[engine.autoLevelCapping].uri, 0),
  'low0.ts',
)
media.dispatchEvent(new Event('timeupdate'))
assert.equal(engine.autoLevelCapping, 1)
assert.equal(
  await readFragment(levels[engine.autoLevelCapping].uri, 3),
  'high3.ts',
)
assert.equal(await readFragment(engine.audioTracks[0].url, 3), 'audio3.ts')
assert.equal(media.currentTime, 2)
media.dispatchEvent(new Event('seeking'))
media.dispatchEvent(new Event('timeupdate'))
assert.equal(engine.autoLevelCapping, 0)
stop()
// A different cut with the same episode, duration and selected language
// has no authority over the original session's upper level.
const other = await openEpisode(
  service,
  {
    url: 'https://example.invalid/recut.mkv',
    episode: 'ep1',
    language: 'en',
    session: '1'.repeat(32),
    ceiling: 1080,
  },
  signal,
  () => assert.fail('recut failed'),
  request,
)
assert.ok(other)
assert.equal(
  other.episodeRenditions[1].duration,
  source.episodeRenditions[0].duration,
)
assert.notEqual(
  other.episodeRenditions[1].timeline,
  source.episodeRenditions[0].timeline,
)
levels[1].uri = other.episodeRenditions[1].uri
const release = followEpisode(
  engine,
  'ep1',
  ['en'],
  [source.episodeRenditions[0], other.episodeRenditions[1]],
  1080,
)
assert.equal(levels.length, 1)
release()
await other.close()
await source.close()
assert.equal((await request(source.url)).status, 404)
