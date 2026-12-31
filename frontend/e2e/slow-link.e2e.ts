// A link slower than the film: the picture waits for the next segment, and
// the episode goes on when it comes (#6022).
import { readFileSync } from 'node:fs'
import { browseSeason, serveWholeEpisode } from './playback-support'
import { expect, loginAsBruno, reactHydrated, test } from './support'

test.describe.configure({ mode: 'parallel' })

const hls = (file: string) =>
  readFileSync(new URL('fixture-hls/' + file, import.meta.url))
const SLOW = Number(process.env.SLOW_MS ?? 25_000)

for (const captions of ['none', 'fail'] as const) {
  test(`REPRO ${captions}`, async ({ page }) => {
    test.setTimeout(150_000)
    await serveWholeEpisode(page)
    await loginAsBruno(page)
    await page.addInitScript(() => {
      localStorage.setItem('finder-motor', '1')
      localStorage.setItem('finder-motor-remux', '1')
    })
    await page.goto('/serie/tt9050703')
    await browseSeason(page, 1)
    const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
    await reactHydrated(start)
    let t0 = Date.now()
    const log: string[] = []
    const say = (what: string) => {
      log.push(((Date.now() - t0) / 1000).toFixed(1) + ' ' + what)
    }
    const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
    const made = new Map<string, Promise<void>>()
    await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
      const url = new URL(route.request().url())
      if (url.port !== '11471') return route.abort('connectionrefused')
      if (url.pathname === '/filmes')
        return route.fulfill({
          headers: cors,
          json: { service: 'filmes-motor', ready: true, remux: true },
        })
      const m = /^\/hlsv2\/(\w+)(?:\/(.+))?$/.exec(url.pathname)
      if (!m) return route.fulfill({ headers: cors, status: 404 })
      if (route.request().method() === 'DELETE') {
        say('DELETE')
        return route.fulfill({ headers: cors, status: 204 })
      }
      const file = m[2]!
      const list = (body: string) =>
        route.fulfill({
          headers: { ...cors, 'content-type': 'application/vnd.apple.mpegurl' },
          body,
        })
      if (file === 'master.m3u8')
        return list(
          '#EXTM3U\n' +
            (captions !== 'none'
              ? '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Portuguese",LANGUAGE="pt-BR",DEFAULT=YES,AUTOSELECT=YES,URI="text.m3u8"\n'
              : '') +
            '#EXT-X-STREAM-INF:BANDWIDTH=300000,CODECS="avc1.64000c,mp4a.40.2"' +
            (captions !== 'none' ? ',SUBTITLES="s"' : '') +
            '\nmedia.m3u8\n',
        )
      if (file === 'media.m3u8')
        return list(
          '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-TARGETDURATION:6\n#EXT-X-PLAYLIST-TYPE:VOD\n#EXT-X-MAP:URI="init.mp4"\n' +
            Array.from(
              { length: 238 },
              (_, i) =>
                (i ? '#EXT-X-DISCONTINUITY\n#EXT-X-MAP:URI="init.mp4"\n' : '') +
                `#EXTINF:6,\nsegment${i}.m4s\n`,
            ).join('') +
            '#EXT-X-ENDLIST\n',
        )
      if (file === 'text.m3u8')
        return list(
          '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-PLAYLIST-TYPE:VOD\n' +
            Array.from(
              { length: 238 },
              (_, i) => `#EXTINF:6,\ntext${i}.vtt\n`,
            ).join('') +
            '#EXT-X-ENDLIST\n',
        )
      if (file.endsWith('.vtt')) {
        say('504 ' + file)
        return route.fulfill({ headers: cors, status: 504 })
      }
      if (file === 'init.mp4')
        return route.fulfill({ headers: cors, body: hls(file) })
      const n = Number(/\d+/.exec(file)![0])
      say('ask ' + file)
      // As the Motor: work begun by a request goes on when it leaves.
      const key = m[1] + file
      if (!made.has(key))
        made.set(key, new Promise((r) => setTimeout(r, n ? SLOW : 0)))
      await made.get(key)
      say('send ' + file)
      return route
        .fulfill({ headers: cors, body: hls('segment0.m4s') })
        .catch(() => {})
    })
    page.on('requestfailed', (r) => {
      if (r.url().includes('/hlsv2/'))
        say(
          'dropped ' + r.url().split('/').at(-1) + ' ' + r.failure()?.errorText,
        )
    })
    page.on('request', (r) => {
      if (
        r.method() === 'POST' &&
        r.url().includes('/api/') &&
        !r.url().endsWith('/resolver')
      )
        say(
          'POST ' +
            new URL(r.url()).pathname +
            ' ' +
            (r.postData() ?? '').slice(0, 1500),
        )
    })
    await page.route('**/api/tv/resolver', async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>
      say('resolver ' + JSON.stringify(body))
      if (body.from)
        return route.fulfill({ status: 404, json: { error: 'no_source' } })
      const file = {
        next: 1,
        fileId: 'a'.repeat(64),
        resolution: 1080,
        audio: ['ja'],
        url: 'https://example.invalid/a.mkv',
      }
      return route.fulfill({
        json: {
          ...file,
          remux: true,
          originalAudio: ['ja'],
          remaining: 0,
          sources: [1],
          sourceDetails: [file],
        },
      })
    })
    await page.route('https://example.invalid/**', (route) =>
      route.fulfill({ status: 404 }),
    )
    await page.exposeFunction('tell', (what: string) => say(what))
    t0 = Date.now()
    await start.click()
    const video = page.getByLabel('Reprodução de T1E2')
    for (let i = 0; i < 34; i++) {
      await page.waitForTimeout(2000)
      const at = await video
        .evaluate(
          (v: HTMLVideoElement) =>
            `${v.currentTime.toFixed(1)} rs=${v.readyState} err=${v.error?.code}`,
          undefined,
          { timeout: 500 },
        )
        .catch(() => 'gone')
      say('at ' + at)
      if (at === 'gone' && i > 3) break
    }
    say((await page.locator('#player').locator('..').innerText()).slice(0, 400))
    console.log(log.join('\n'))
    expect(true).toBe(true)
  })
}
