// A link slower than the film: the picture waits for the next segment, and the
// episode goes on when it comes. A source or a Motor that is gone still ends
// it, each with its reason (#6022).
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { isolateEpisodePosition } from './playback-steps'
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

/** What the search for another file answers. */
const NOTHING = { status: 404, json: { error: 'no_source' } }
const BUSY = { status: 503, json: { error: 'unavailable' } }

/** The server's list, of which only the first is allowed: the others are dubs. */
const listOf = (files: number, url: string, audio: string) => {
  const file = (n: number) => ({
    next: n + 1,
    fileId: 'abcdef'[n]!.repeat(64),
    resolution: 1080,
    audio: [n ? 'pt-BR' : audio],
  })
  const sourceDetails = Array.from({ length: files }, (_, n) => file(n))
  return {
    ...sourceDetails[0]!,
    url,
    originalAudio: [audio],
    remaining: files - 1,
    sources: sourceDetails.map(({ next }) => next),
    sourceDetails,
  }
}

/** T1E2 through a Motor that gives its first segment at once, and the second
 * as `second` says. The title has `files`, and only this one is allowed. While
 * `down`, the engine behind the Motor's gate is not there. */
async function playsTheOnlyFile(
  page: Page,
  second: (route: Route, cors: Record<string, string>) => unknown,
  { files = 1, search = NOTHING, down = (): boolean => false } = {},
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
        json: { service: 'filmes-motor', ready: !down(), remux: true },
      })
    if (down()) return route.fulfill({ headers: cors, status: 503, json: {} })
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
  // Where one test stops is not where the next begins.
  await isolateEpisodePosition(page)
  await page.route('**/api/tv/resolver', (route) => {
    const { from } = route.request().postDataJSON() as { from: number }
    seen.asked.push(from)
    if (from) return route.fulfill(search)
    const found = listOf(files, 'https://example.invalid/a.mkv', 'ja')
    return route.fulfill({ json: { ...found, remux: true } })
  })
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect.poll(() => seen.segments).toBe(1)
  // It played all it had: Chrome says that it waits up to 1 s before the end.
  await expect.poll(at, { timeout: 20_000 }).toBeGreaterThan(5)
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

for (const files of [1, 6])
  test(`a segment that takes 100 seconds holds the only file of ${files}, and it goes on`, async ({
    page,
  }) => {
    const made = Promise.withResolvers<void>()
    const { video, at, seen, passes } = await playsTheOnlyFile(
      page,
      async (route, headers) => {
        await made.promise
        await route.fulfill({ headers, body: hls('segment0.m4s') })
      },
      { files },
    )
    // The clock jumps only once the film stands still.
    let last = 0
    await expect
      .poll(async () => {
        const before = last
        last = await at()
        return last - before
      })
      .toBe(0)
    await passes(100)
    await expect(video).toBeVisible()
    const says = page.getByText('A fonte está lenta.')
    await expect(says).toBeVisible()
    expect(await at()).toBeLessThan(6.5)
    expect(seen).toEqual({ asked: [0], segments: 1, dropped: 0 })
    made.resolve()
    await expect.poll(at, { timeout: 15_000 }).toBeGreaterThan(8)
    await expect(says).toBeHidden()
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

for (const room of [true, false])
  test(`with 6 files listed, a full disk ${room ? 'that gets room goes on' : 'ends the film'} with no other file asked for`, async ({
    page,
  }) => {
    let full = true
    const { at, seen, passes } = await playsTheOnlyFile(
      page,
      (route, headers) =>
        full
          ? route.fulfill({ headers, status: 500, contentType: 'text/plain' })
          : route.fulfill({ headers, body: hls('segment0.m4s') }),
      { files: 6 },
    )
    const says = page.getByText('não conseguiu gravar o filme.')
    await expect(async () => {
      await passes(5)
      await expect(says).toBeVisible({ timeout: 200 })
    }).toPass({ timeout: 20_000 })
    if (room) {
      full = false
      await passes(10)
      await expect.poll(at, { timeout: 15_000 }).toBeGreaterThan(8)
      await expect(says).toBeHidden()
    } else
      await expect(async () => {
        await passes(24)
        await expect(
          page.getByText('Libere espaço em disco e tente de novo.'),
        ).toBeVisible({ timeout: 100 })
      }).toPass({ timeout: 40_000 })
    expect(seen.asked).toEqual([0])
  })

for (const back of [true, false])
  test(`with 6 files listed, a Motor whose engine ends ${back ? 'and starts again goes on' : 'for good ends the film'}`, async ({
    page,
  }) => {
    let engine: 'up' | 'down' | 'new' = 'up'
    const { at, seen, passes } = await playsTheOnlyFile(
      page,
      (route, headers) => {
        if (engine === 'new')
          return route.fulfill({ headers, body: hls('segment0.m4s') })
        engine = 'down'
        return route.fulfill({ headers, status: 502, json: {} })
      },
      { files: 6, down: () => engine === 'down' },
    )
    const says = page.getByText(
      'O Motor do filmes parou de responder. Tentando de novo do mesmo ponto.',
    )
    await expect(says).toBeVisible()
    expect(seen.asked).toEqual([0])
    if (back) {
      engine = 'new'
      await passes(2)
      await expect.poll(at, { timeout: 15_000 }).toBeGreaterThan(8)
      await expect(says).toBeHidden()
      expect(seen.asked).toEqual([0])
      return
    }
    await expect(async () => {
      await passes(5)
      await expect(says).toBeHidden({ timeout: 100 })
    }).toPass({ timeout: 20_000 })
    await expect(
      page.getByText('O Motor do filmes parou de responder.'),
    ).toBeVisible()
  })

test('with 6 files listed, one failure while the film plays changes nothing on the screen', async ({
  page,
}) => {
  let failed = false
  const { at, seen } = await playsTheOnlyFile(
    page,
    (route, headers) => {
      if (failed) return route.fulfill({ headers, body: hls('segment0.m4s') })
      failed = true
      return route.fulfill({ headers, status: 502 })
    },
    { files: 6 },
  )
  await expect.poll(at, { timeout: 15_000 }).toBeGreaterThan(8)
  await expect(page.getByText('Tentando')).toBeHidden()
  expect(seen).toEqual({ asked: [0], segments: 2, dropped: 0 })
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

// hls.js's own tries take 31 s: the second case is past them.
for (const [seconds, search, says] of [
  [20, NOTHING, 'finds nothing'],
  [45, NOTHING, 'finds nothing'],
  [45, BUSY, 'fails'],
] as const)
  test(`with 6 files listed, a source gone for ${seconds} s comes back when the search ${says}`, async ({
    page,
  }) => {
    let dead = true
    const { at, seen, passes } = await playsTheOnlyFile(
      page,
      (route, headers) =>
        dead
          ? route.fulfill({ headers, status: 502 })
          : route.fulfill({ headers, body: hls('segment0.m4s') }),
      { files: 6, search },
    )
    for (let left = seconds; left > 0; left -= 5) {
      await passes(5)
      await page.waitForTimeout(100)
    }
    dead = false
    await passes(16)
    await expect.poll(at, { timeout: 8000 }).toBeGreaterThan(8)
    // The server's failure is asked for once more, as any.
    expect(seen.asked.filter(Boolean).length).toBeLessThanOrEqual(2)
  })

test('with 6 files listed, a source that never comes back ends the film with its reason, after one search', async ({
  page,
}) => {
  const { seen, passes } = await playsTheOnlyFile(
    page,
    (route, headers) => route.fulfill({ headers, status: 502 }),
    { files: 6 },
  )
  await expect(async () => {
    await passes(24)
    await expect(
      page.getByText('A fonte parou de mandar o vídeo.'),
    ).toBeVisible({ timeout: 100 })
  }).toPass({ timeout: 40_000 })
  expect(seen.asked).toEqual([0, 1])
})

/** A film through a Motor whose playlists and segments `answer` gives, or the
 * status it refuses them with. The title has `files`, and only this one is
 * allowed: another is `searched` for in vain. */
async function opensAFilm(
  page: Page,
  files: number,
  answer: (file: string) => Promise<string | Buffer | number>,
  searched?: Promise<void>,
) {
  await loginAsBruno(page)
  await page.clock.install()
  await page.addInitScript(() => {
    localStorage.setItem('finder-motor', '1')
    localStorage.setItem('finder-motor-remux', '1')
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
  const seen = { asked: [] as number[], files: [] as string[] }
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
    const { port, pathname } = new URL(route.request().url())
    if (port !== '11471') return route.abort('connectionrefused')
    if (pathname === '/filmes')
      return route.fulfill({
        headers: cors,
        json: { service: 'filmes-motor', ready: true, remux: true },
      })
    const file = pathname.split('/').at(-1)!
    if (!/\.(m3u8|mp4|m4s)$/.test(file))
      return route.fulfill({ headers: cors, status: 404 })
    seen.files.push(file)
    const body = await answer(file)
    const type = file.endsWith('.m3u8')
      ? 'application/vnd.apple.mpegurl'
      : 'video/mp4'
    // The page may have left this request.
    await route
      .fulfill(
        typeof body === 'number'
          ? { headers: cors, status: body }
          : { headers: { ...cors, 'content-type': type }, body },
      )
      .catch(() => {})
  })
  await page.route('**/api/tv/resolver', async (route) => {
    const { from, expectedFile } = route.request().postDataJSON() as {
      from: number
      expectedFile?: string
    }
    if (!expectedFile) seen.asked.push(from)
    if (from) {
      await searched
      return route.fulfill(NOTHING)
    }
    const found = listOf(files, 'https://example.invalid/a.mkv', 'en')
    return route.fulfill({ json: { ...found, remux: true } })
  })
  await start.click()
  await expect.poll(() => seen.files.length).toBeGreaterThan(0)
  return seen
}

const never = () => new Promise<never>(() => {})
const passes = async (page: Page, seconds: number) => {
  for (let left = seconds; left > 0; left -= 5)
    await page.clock.fastForward(Math.min(left, 5) * 1000)
}

for (const files of [1, 6]) {
  test(`a film that a hung Motor does not open ends with its reason, of ${files} listed`, async ({
    page,
  }) => {
    const seen = await opensAFilm(page, files, never)
    const says = page.getByText('O Motor do filmes parou de responder.')
    await page.clock.fastForward(20_000)
    await expect(says).toBeHidden()
    expect(seen.asked).toEqual([0])
    await expect(async () => {
      await page.clock.fastForward(8000)
      await expect(says).toBeVisible({ timeout: 200 })
    }).toPass({ timeout: 10_000 })
  })

  for (const comes of [true, false])
    test(`a film whose first segment ${comes ? 'takes 70 seconds opens' : 'never comes ends with its reason'}, of ${files} listed`, async ({
      page,
    }) => {
      const listed = Promise.withResolvers<void>()
      const made = Promise.withResolvers<void>()
      const seen = await opensAFilm(page, files, async (file) => {
        if (file.endsWith('.m3u8')) {
          await listed.promise
          return PLAYLISTS[file]!
        }
        if (file === 'init.mp4') return hls(file)
        await made.promise
        return hls('segment0.m4s')
      })
      await passes(page, 15)
      listed.resolve()
      await expect.poll(() => seen.files).toContain('segment0.m4s')
      const slow = page.getByText('A fonte está lenta.')
      await passes(page, 20)
      await expect(slow).toBeHidden()
      expect(seen.asked).toEqual([0])
      await passes(page, 35)
      await expect(slow).toBeVisible()
      // Another file was looked for once, and the first one was not left.
      expect(seen.asked).toEqual(files > 1 ? [0, 1] : [0])
      if (comes) {
        made.resolve()
        const at = () =>
          page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)
        await expect.poll(at, { timeout: 15_000 }).toBeGreaterThan(1)
        await expect(slow).toBeHidden()
        expect(
          seen.files.filter((file) => file === 'segment0.m4s'),
        ).toHaveLength(1)
        return
      }
      const says = page.getByText('A fonte parou de mandar o vídeo.')
      await passes(page, 40)
      await expect(says).toBeHidden()
      await expect(async () => {
        await passes(page, 5)
        await expect(says).toBeVisible({ timeout: 200 })
      }).toPass({ timeout: 10_000 })
    })
}

const SOURCE_LOST = 'A fonte parou de mandar o vídeo.'
const NOTHING_MORE = 'As tentativas automáticas terminaram.'
const MOTOR_LOST = 'O Motor do filmes parou de responder.'
const DISK_FULL = 'Libere espaço em disco e tente de novo.'
test('a film that opens on a full disk says so, with no other file asked for', async ({
  page,
}) => {
  const seen = await opensAFilm(page, 6, async (file) => {
    if (file.endsWith('.m3u8')) return PLAYLISTS[file]!
    return file === 'init.mp4' ? hls(file) : 500
  })
  await expect.poll(() => seen.files).toContain('segment0.m4s')
  await expect(async () => {
    await passes(page, 5)
    await expect(page.getByText(DISK_FULL)).toBeVisible({ timeout: 300 })
  }).toPass({ timeout: 15_000 })
  expect(seen.asked).toEqual([0])
})

for (const during of [true, false])
  for (const [what, gives, says] of [
    ['502', 502, SOURCE_LOST],
    ['404', 404, MOTOR_LOST],
    ['500', 500, DISK_FULL],
    ['a broken segment', Buffer.alloc(200_000, 7), NOTHING_MORE],
  ] as const)
    test(`a slow opening that ends in ${what} ${during ? 'during' : 'after'} the search says why`, async ({
      page,
    }) => {
      const made = Promise.withResolvers<void>()
      const searched = Promise.withResolvers<void>()
      const seen = await opensAFilm(
        page,
        6,
        async (file) => {
          if (file.endsWith('.m3u8')) return PLAYLISTS[file]!
          if (file === 'init.mp4') return hls(file)
          await made.promise
          return gives
        },
        during ? searched.promise : undefined,
      )
      await expect.poll(() => seen.files).toContain('segment0.m4s')
      await passes(page, 50)
      await expect.poll(() => seen.asked).toEqual([0, 1])
      const slow = page.getByText('A fonte está lenta.')
      if (!during) await expect(slow).toBeVisible()
      made.resolve()
      // hls.js asks for a segment of an opening again a few times.
      await passes(page, 45)
      searched.resolve()
      await expect(async () => {
        await passes(page, 5)
        await expect(page.getByText(says)).toBeVisible({ timeout: 300 })
      }).toPass({ timeout: 8000 })
      await expect(slow).toBeHidden()
      expect(seen.asked).toEqual([0, 1])
    })

const CLIP = readFileSync(new URL('sustained.mkv', import.meta.url))

/** A film Chrome plays as it is. Its link breaks after 8 of its 60 seconds, and
 * refuses every request while `link.dead`. */
async function playsAlone(page: Page) {
  const link = { dead: true, broke: false }
  const server = createServer(({ headers }, response) => {
    if (link.dead && link.broke) return response.writeHead(503).end()
    const [, from = '0', to] =
      /^bytes=(\d+)-(\d*)/.exec(headers.range ?? '') ?? []
    const at = Number(from)
    const end = Math.min(to ? Number(to) : Infinity, CLIP.length - 1)
    response.writeHead(206, {
      'content-type': 'video/x-matroska',
      'accept-ranges': 'bytes',
      'content-length': end - at + 1,
      'content-range': `bytes ${at}-${end}/${CLIP.length}`,
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range',
    })
    const held = Math.round((CLIP.length * 8) / 60)
    // Its index, at the end, is read as it opens.
    if (!link.dead || to || at >= held)
      return response.end(CLIP.subarray(at, end + 1))
    response.write(CLIP.subarray(at, held))
    setTimeout(() => {
      link.broke = true
      response.destroy()
    }, 3000)
  })
  await new Promise<void>((ready) => server.listen(0, 'localhost', ready))
  const { port } = server.address() as AddressInfo
  await loginAsBruno(page)
  await page.clock.install()
  const asked: number[] = []
  await page.route('**/api/tv/resolver', (route) => {
    const { from, expectedFile } = route.request().postDataJSON() as {
      from: number
      expectedFile?: string
    }
    // One search asks for each listed file by name, and then for any.
    if (!expectedFile) asked.push(from)
    if (from) return route.fulfill(NOTHING)
    const found = listOf(6, `http://localhost:${port}/a.mkv`, 'en')
    return route.fulfill({
      json: { ...found, remux: false, selfSufficient: true },
    })
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  const at = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  await expect
    .poll(at, { timeout: 15_000, intervals: [100] })
    .toBeGreaterThan(1)
  return {
    at,
    asked,
    link,
    passes: async (seconds: number) => {
      for (let left = seconds; left > 0; left -= 5) {
        await page.clock.fastForward(Math.min(left, 5) * 1000)
        await page.waitForTimeout(50)
      }
    },
    close: () => {
      server.closeAllConnections()
      server.close()
    },
  }
}

test('a file played as it is, whose link breaks for a while, goes on from the same place', async ({
  page,
}) => {
  const { at, asked, link, passes, close } = await playsAlone(page)
  const says = page.getByText('Tentando de novo do mesmo ponto.')
  await expect(async () => {
    await passes(5)
    await expect(says).toBeVisible({ timeout: 200 })
  }).toPass({ timeout: 20_000 })
  link.dead = false
  await passes(60)
  await expect.poll(at, { timeout: 10_000 }).toBeGreaterThan(5)
  await expect(says).toBeHidden()
  expect(asked).toEqual([0, 1])
  close()
})

test('a file played as it is, whose link never comes back, ends with its reason', async ({
  page,
}) => {
  const { asked, passes, close } = await playsAlone(page)
  await expect(async () => {
    await passes(20)
    await expect(
      page.getByText('A fonte parou de mandar o vídeo.'),
    ).toBeVisible({ timeout: 100 })
  }).toPass({ timeout: 30_000 })
  expect(asked).toEqual([0, 1])
  close()
})
