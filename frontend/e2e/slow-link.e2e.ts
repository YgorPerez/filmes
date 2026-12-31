// A link slower than the film: the picture waits for the next segment, and the
// episode goes on when it comes. A source or a Motor that is gone still ends
// it, each with its reason (#6022).
import { readFileSync } from 'node:fs'
import { browseSeason, serveWholeEpisode } from './playback-support'
import { expect, loginAsBruno, reactHydrated, test } from './support'
import type { Page, Route } from '@playwright/test'

const hls = (file: string) =>
  readFileSync(new URL('fixture-hls/' + file, import.meta.url))
const SEGMENTS = Array.from({ length: 238 }, (_, n) => n)
const list = (lines: string[]) =>
  ['#EXTM3U', '#EXT-X-PLAYLIST-TYPE:VOD', '#EXT-X-TARGETDURATION:6', ...lines]
    .concat('#EXT-X-ENDLIST', '')
    .join('\n')
const PLAYLISTS: Record<string, string> = {
  'master.m3u8':
    '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=300000,CODECS="avc1.64000c,mp4a.40.2"\nmedia.m3u8\n',
  // Every segment is the same clip, so each begins its own time.
  'media.m3u8': list(
    SEGMENTS.flatMap((n) => [
      ...(n ? ['#EXT-X-DISCONTINUITY'] : []),
      '#EXT-X-MAP:URI="init.mp4"',
      '#EXTINF:6,',
      `segment${n}.m4s`,
    ]),
  ),
}

/** T1E2 through a Motor that gives its first segment at once, and the second
 * as `second` says. The title has this one file. */
async function playsTheOnlyFile(
  page: Page,
  second: (route: Route, cors: Record<string, string>) => unknown,
) {
  await serveWholeEpisode(page)
  await loginAsBruno(page)
  await page.clock.install()
  await page.addInitScript(() => {
    localStorage.setItem('finder-motor', '1')
    localStorage.setItem('finder-motor-remux', '1')
  })
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
  const seen = { asked: [] as number[], segments: 0, dropped: 0 }
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) => {
    const { port, pathname } = new URL(route.request().url())
    if (port !== '11471') return route.abort('connectionrefused')
    if (pathname === '/filmes')
      return route.fulfill({
        headers: cors,
        json: { service: 'filmes-motor', ready: true, remux: true },
      })
    const file = pathname.split('/').at(-1)!
    const body = PLAYLISTS[file]
    if (body)
      return route.fulfill({
        headers: { ...cors, 'content-type': 'application/vnd.apple.mpegurl' },
        body,
      })
    if (file === 'init.mp4')
      return route.fulfill({ headers: cors, body: hls(file) })
    if (file === 'segment1.m4s') {
      seen.segments++
      return second(route, cors)
    }
    if (file.startsWith('segment'))
      return route.fulfill({ headers: cors, body: hls('segment0.m4s') })
    return route.fulfill({ headers: cors, status: 404 })
  })
  page.on('requestfailed', (request) => {
    if (request.url().endsWith('/segment1.m4s')) seen.dropped++
  })
  await page.route('https://example.invalid/**', (route) =>
    route.fulfill({ status: 404 }),
  )
  await page.route('**/api/tv/resolver', (route) => {
    const { from } = route.request().postDataJSON() as { from: number }
    seen.asked.push(from)
    if (from)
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
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(() => seen.segments).toBe(1)
  // It played all it had.
  await expect.poll(at, { timeout: 20_000 }).toBeGreaterThan(5.5)
  return {
    video,
    at,
    seen,
    passes: async (seconds: number) => {
      for (let left = seconds; left > 0; left -= 8)
        await page.clock.fastForward(Math.min(left, 8) * 1000)
    },
  }
}

test('a segment that takes 100 seconds holds the only file, and it goes on', async ({
  page,
}) => {
  const made = Promise.withResolvers<void>()
  const { video, at, seen, passes } = await playsTheOnlyFile(
    page,
    async (route, headers) => {
      await made.promise
      await route.fulfill({ headers, body: hls('segment0.m4s') })
    },
  )
  await passes(100)
  await expect(video).toBeVisible()
  expect(await at()).toBeLessThan(6.5)
  expect(seen).toEqual({ asked: [0], segments: 1, dropped: 0 })
  made.resolve()
  await expect.poll(at, { timeout: 15_000 }).toBeGreaterThan(8)
  expect(seen).toEqual({ asked: [0], segments: 1, dropped: 0 })
})

test('a source that fails is asked for the same place again, and comes back', async ({
  page,
}) => {
  let dead = true
  const { at, seen, passes } = await playsTheOnlyFile(page, (route, headers) =>
    dead
      ? route.fulfill({ headers, status: 502 })
      : route.fulfill({ headers, body: hls('segment0.m4s') }),
  )
  const says = page.getByText('Tentando de novo do mesmo ponto.')
  await expect(async () => {
    await passes(5)
    await expect(says).toBeVisible({ timeout: 200 })
  }).toPass({ timeout: 20_000 })
  dead = false
  await passes(10)
  await expect.poll(at, { timeout: 15_000 }).toBeGreaterThan(8)
  await expect(says).toBeHidden()
  expect(seen.asked).toEqual([0])
})

for (const [gone, answer, reason] of [
  [
    'source',
    (route: Route, headers: Record<string, string>) =>
      route.fulfill({ headers, status: 502 }),
    'A fonte parou de mandar o vídeo.',
  ],
  [
    'Motor',
    (route: Route) => route.abort('connectionrefused'),
    'O Motor do filmes parou de responder.',
  ],
] as const)
  test(`a ${gone} that is gone ends the film with its reason`, async ({
    page,
  }) => {
    const { passes } = await playsTheOnlyFile(page, answer)
    await expect(async () => {
      await passes(24)
      await expect(page.getByText(reason)).toBeVisible({ timeout: 100 })
    }).toPass({ timeout: 40_000 })
  })
