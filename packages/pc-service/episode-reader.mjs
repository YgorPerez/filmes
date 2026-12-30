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
    ceiling: 2160,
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
  duration: 64,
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
  bandwidthEstimate: 18_000_000,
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
  2160,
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
    ceiling: 2160,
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
  2160,
)
assert.equal(levels.length, 1)
release()
await other.close()
await source.close()
assert.equal((await request(source.url)).status, 404)

if (process.env.EPISODE_CHROME) {
  const { createRequire, stripTypeScriptTypes } = await import('node:module')
  const { readFile } = await import('node:fs/promises')
  const require = createRequire(
    new URL('../../frontend/package.json', import.meta.url),
  )
  const { chromium } = require('playwright')
  const hls = createRequire(require.resolve('@videojs/hlsjs-video')).resolve(
    'hls.js',
  )
  const browser = await chromium.launch({ headless: true, channel: 'chrome' })
  try {
    const page = await browser.newPage()
    await page.context().grantPermissions(['local-network-access'])
    await page.route('http://127.0.0.1:9876/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/')
        return route.fulfill({
          contentType: 'text/html',
          body: '<video muted></video>',
        })
      if (path === '/fast.m3u8')
        return route.fulfill({
          contentType: 'application/vnd.apple.mpegurl',
          body: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nregular.m3u8\n',
        })
      const file =
        path === '/episode-loader.ts'
          ? '../../frontend/src/ui/episode-loader.ts'
          : '../finder' + path
      const body = stripTypeScriptTypes(
        await readFile(new URL(file, import.meta.url), 'utf8'),
      )
      await route.fulfill({ contentType: 'text/javascript', body })
    })
    await page.goto('http://127.0.0.1:9876/')
    await page.addScriptTag({ path: hls })
    const result = await page.evaluate(async (base) => {
      const { raceEpisode } = await import('/episode-loader.ts')
      const { followEpisode } = await import('/media-reading.ts')
      const { prepareEpisode } = await import('/local-service.ts')
      const ordinary = new window.Hls({ autoStartLoad: false })
      let abandoned
      const release = raceEpisode(
        ordinary,
        (signal) => {
          abandoned = signal
          return new Promise((resolve) =>
            signal.addEventListener('abort', () => resolve(undefined)),
          )
        },
        () => {
          throw Error('unexpected grant')
        },
      )
      const parsed = new Promise((resolve) =>
        ordinary.once('hlsManifestParsed', resolve),
      )
      ordinary.loadSource('http://127.0.0.1:9876/fast.m3u8')
      await Promise.race([
        parsed,
        new Promise((_, reject) =>
          setTimeout(() => reject(Error('blocked startup')), 3000),
        ),
      ])
      if (!abandoned?.aborted)
        throw Error('pending grant survived ordinary startup')
      release()
      ordinary.destroy()
      const errors = []
      const prepare = prepareEpisode(
        { kind: 'motor', base, episodes: true, remux: true },
        {
          url: 'https://example.invalid/show.mkv',
          episode: 'ep1',
          language: 'en',
          session: 'a'.repeat(32),
          ceiling: 2160,
        },
        new AbortController().signal,
        (reason) => errors.push(reason),
      )
      const video = document.querySelector('video')
      const engine = new window.Hls({
        capLevelToPlayerSize: false,
        maxBufferLength: 24,
      })
      const heights = []
      const trace = []
      engine.on('hlsFragBuffered', (_, { frag: f }) =>
        trace.push([
          video.currentTime.toFixed(2),
          f.type,
          f.sn,
          f.level,
          f.startPTS,
          f.endPTS,
          video.buffered.length && video.buffered.end(0),
        ]),
      )
      let grant
      let stop
      engine.on('hlsFragLoaded', () => stop?.loaded())
      engine.on('hlsError', (_, data) => {
        trace.push([
          data.details,
          video.currentTime,
          data.frag?.sn,
          data.frag?.type,
        ])
        errors.push([data.details, data.frag?.sn, data.frag?.type, data.fatal])
        stop?.onError(_, data)
      })
      engine.on('hlsManifestParsed', () => {
        stop = followEpisode(
          engine,
          'ep1',
          ['en'],
          grant.episodeRenditions,
          2160,
        )
        video.playbackRate = 1
        void video.play()
      })
      let maxCap = -1
      let maxHeld = 0
      video.ontimeupdate = () => {
        maxCap = Math.max(maxCap, engine.autoLevelCapping)
        if (video.buffered.length)
          maxHeld = Math.max(maxHeld, video.buffered.end(0) - video.currentTime)
      }
      const waits = []
      video.onwaiting = () => {
        if (video.currentTime > 0) waits.push(video.currentTime)
      }
      let last = 0
      let maxGap = 0
      const samples = []
      function frame(now, { mediaTime, width, height }) {
        if (last) maxGap = Math.max(maxGap, now - last)
        last = now
        if (
          !samples.length ||
          samples.at(-1)[2] !== height ||
          mediaTime - samples.at(-1)[0] >= 4
        )
          samples.push([mediaTime, width, height])
        video.requestVideoFrameCallback(frame)
      }
      video.requestVideoFrameCallback(frame)
      video.onresize = () => heights.push(video.videoHeight)
      engine.attachMedia(video)
      const detach = raceEpisode(engine, prepare, (result) => {
        grant = result
        engine.startLevel = 0
        engine.autoLevelCapping = 0
      })
      engine.loadSource(base + 'ordinary.m3u8')
      await Promise.race([
        new Promise((resolve) => (video.onended = resolve)),
        new Promise((resolve) => setTimeout(resolve, 78000)),
      ])
      const observation = {
        trace,
        samples,
        maxGap,
        waits,
        ended: video.ended,
        maxCap,
        maxHeld,
        duration: video.duration,
        heights,
        errors,
        time: video.currentTime,
        frames: video.getVideoPlaybackQuality().totalVideoFrames,
        audio: video.webkitAudioDecodedByteCount,
        cap: engine.autoLevelCapping,
        rate: engine.bandwidthEstimate,
      }
      stop?.()
      detach()
      engine.destroy()
      return observation
    }, base)
    console.log(JSON.stringify(result))
    const height = process.env.EPISODE_UHD ? 2160 : 720
    assert.deepEqual(result.heights, [360, height])
    assert.ok(result.ended && result.frames > 1400 && result.audio > 0)
    assert.deepEqual(result.waits, [])
    assert.ok(result.maxGap < 1000)
    assert.ok(
      result.errors.every(
        ([detail, , , fatal]) =>
          detail === 'bufferAppendNoProgress' && fatal === false,
      ),
    )
    const upgrade = result.samples.findIndex(([, , h]) => h === height)
    assert.ok(upgrade > 0 && result.samples[upgrade][0] <= 48)
    assert.ok(result.samples.at(-1)[0] >= 59)
    for (const [time, width, h] of result.samples.slice(upgrade)) {
      assert.equal(width, (height * 16) / 9, String(time))
      assert.equal(h, height, String(time))
    }
  } finally {
    await browser.close()
  }
}
