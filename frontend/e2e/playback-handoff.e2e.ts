// What plays elsewhere or next: the app, VLC, the Motor, and the episodes of a show.
import {
  browseSeason,
  keepPositionsInPage,
  stubAudioTracks,
  openPlayerPanel,
  serveWholeEpisode,
  wholePlayer,
} from './playback-support'
import { readFileSync } from 'node:fs'
import { GOOGLE_PORT } from './servers'
import type { BrowserContext, Locator, Page, Request } from '@playwright/test'
import { createHousehold, pairTv, tvPosition, personView } from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'
import {
  ANDROID_PHONE,
  barPointer,
  START,
  choosePlaying,
  chooseSource,
  closeDuringPause,
  describedSources,
  filmPage,
  playbackRequests,
  playbackTracks,
  saveEpisodePosition,
  startFilm,
  vlcLink,
} from './playback-steps'

test.describe.configure({ mode: 'default' })
test.beforeEach(({ isMobile }, info) =>
  test.skip(
    Boolean(isMobile) && !info.tags.includes('@layout'),
    'The two projects share Bruno’s saved positions and viewings',
  ),
)

/** Both sources fail. `attempts` has each source the player fetched, in
 * order: each once, since only the element React put in the page gets a
 * `src`. `tested` has the links read once more for the report (#2926), in
 * any order: each once. `resolved` has the `from` of each resolve the player asked the
 * server for: each source once. */
async function failBothSources(page: Page) {
  const attempts: string[] = []
  const tested: string[] = []
  const resolved: number[] = []
  await page.route(/\/fixture(?:-96)?\.webm$/, async (route) => {
    const request = route.request()
    // The player reads a file as media; the test, one byte of it.
    const byTest =
      request.resourceType() === 'fetch' &&
      request.headers().range === 'bytes=0-0'
    ;(byTest ? tested : attempts).push(new URL(request.url()).pathname)
    await route.fulfill({ contentType: 'video/webm', body: 'invalid' })
  })
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/resolver'))
      resolved.push((request.postDataJSON() as { from: number }).from)
  })
  return { attempts, tested, resolved }
}

/** The stable APK, there to download while `ready`. */
async function serveStableApk(context: BrowserContext) {
  // A phone already invited to install: the sheet (#2946) is `pwa.e2e.ts`'s.
  await context.addInitScript(() =>
    localStorage.setItem('filmes:instalar-agora-nao', '1'),
  )
  const apk = { ready: true }
  await context.route('**/android/estavel/Finder.apk', (route) =>
    apk.ready
      ? route.fulfill({
          contentType: 'application/vnd.android.package-archive',
          headers: { 'content-length': '4' },
          body: 'apk!',
        })
      : route.fulfill({ status: 404 }),
  )
  return apk
}

/** Plays `film` from 37 minutes in, and both sources fail. */
async function failAt37Minutes(page: Page, film: string) {
  await page.goto(`/filme/${film}`)
  const start = page.getByRole('button', { name: START })
  await reactHydrated(start)
  await failBothSources(page)
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { position: 2220000, revisions: [0] } }),
  )
  await start.click()
  return start
}

/** Back in the browser, in a new tab of the same profile. The tab that tried
 * the app's intent is left alone: on Linux, Chrome may keep its prompt to
 * open an external app over that tab, and then no tap there reaches the
 * page (#2577). */
async function returnTo(context: BrowserContext, path: string) {
  const tab = await context.newPage()
  await tab.goto(path)
  return tab
}

/** The browser tried the app's intent, which a desktop Chrome cannot open:
 * the page stays, and a reload no longer races that navigation. */
const intentTried = (page: Page) =>
  page.waitForEvent('requestfailed', (request) =>
    request.url().startsWith('intent:'),
  )

/** The Motor's card, in the open (#4919). */
const motorCard = (page: Page) =>
  page.getByRole('region', { name: 'Motor do filmes' })

/** Four files of a title: the first opens and breaks, and Real-Debrid
 * blocked the others, or all four with `all` (#2762). */
async function blockedFiles(page: Page, { all = false, count = 4 } = {}) {
  const files = [1, 2, 3, 4].slice(0, count).map((next) => ({
    next,
    fileId: String(next).repeat(64),
    resolution: 1080,
    audio: ['de'],
  }))
  const listing = {
    sources: files.map((f) => f.next),
    sourceDetails: files,
  }
  await page.route('**/api/tv/resolver', async (route) => {
    const { failedFiles, manual } = route.request().postDataJSON() as {
      failedFiles: string[]
      manual?: boolean
    }
    // A file asked for by itself is refused, never stepped over.
    if (manual)
      return route.fulfill({ status: 451, json: { error: 'file_restricted' } })
    const [file, ...others] = files.filter(
      (f) => !failedFiles.includes(f.fileId),
    )
    if (!file)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    if (!all && file.next === 1)
      return route.fulfill({
        json: {
          ...listing,
          ...file,
          remaining: others.length,
          url: `http://localhost:${GOOGLE_PORT}/broken.webm`,
        },
      })
    return route.fulfill({
      status: 202,
      json: {
        ...listing,
        advance: {
          fileId: file.fileId,
          next: file.next,
          remaining: others.length,
          reason: 'file_restricted',
        },
      },
    })
  })
}

test.describe('Android fallback', () => {
  test.use(ANDROID_PHONE)
  test('opens the intended film and keeps retry available without an installed app', async ({
    page,
    request,
  }, info) => {
    await loginAsBruno(page)
    await page.goto('/filme/tt9000101')
    const start = page.getByRole('button', {
      name: /^(Assistir filme|Continuar de )/u,
    })
    await reactHydrated(start)
    const { attempts, tested, resolved } = await failBothSources(page)
    await page.route('**/api/tv/posicao', (route) =>
      route.fulfill({ json: { position: 2220000, revisions: [0] } }),
    )
    await start.click()
    await expect(
      page.getByText(/O app do Finder continua de 37:00/),
    ).toBeVisible()
    await snap(page, info, 'android', page.locator('#player').locator('..'))
    const vlc = await vlcLink(page)
    await expect(page.getByText(/37:00.*legenda/i)).toBeVisible()
    await expect(vlc).toHaveAttribute('href', /;l\.position=2220000;/)
    await expect(vlc).toBeVisible()
    expect(attempts).toEqual(['/fixture.webm', '/fixture-96.webm'])
    await expect
      .poll(() => tested.toSorted())
      .toEqual(['/fixture-96.webm', '/fixture.webm'])
    expect(resolved).toEqual([0, 1])
    const app = page.getByRole('link', { name: 'Continuar no app' })
    await expect(app).toHaveAttribute(
      'href',
      /^intent:\/\/play\/tt9000101#Intent;scheme=finder;package=cloud.temestudo.finder.fixture;/,
    )
    const href = (await vlc.getAttribute('href'))!
    const clip =
      /^intent:(\/\/localhost:\d+\/fixture-96\.webm)#Intent;scheme=http;type=video\/\*;package=org.videolan.vlc;/.exec(
        href,
      )
    expect(clip).toBeTruthy()
    const media = await request.get('http:' + clip![1], {
      headers: { range: 'bytes=0-' },
    })
    expect(media.status()).toBe(206)
    expect(media.headers()['content-type']).toBe('video/webm')
    const fallback = decodeURIComponent(
      /S.browser_fallback_url=([^;]+)/.exec(href)![1],
    )
    expect(fallback).toBe(page.url() + '#player')
    await page.goto(fallback)
    await expect(
      page.getByRole('button', { name: 'Tentar novamente' }),
    ).toBeVisible()
  })
})

async function playAt37(page: Page) {
  await page.route('**/api/tv/posicao', (route) =>
    route.fulfill({ json: { position: 2220000, revisions: [0] } }),
  )
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', { name: START })
  await reactHydrated(start)
  await start.click()
}

test.describe('blocked files (#2762)', () => {
  test.use(ANDROID_PHONE)
  test('the app leads at her place, and the files Real-Debrid blocked are counted, not offered', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    await blockedFiles(page)
    await playAt37(page)
    const app = page.getByRole('link', { name: 'Continuar no app' })
    await expect(app).toBeVisible()
    await expect(
      page.getByText(/O app do Finder continua de 37:00/),
    ).toBeVisible()
    await expect(
      page.getByText('O serviço de debrid bloqueou 3 fontes deste título.'),
    ).toBeVisible()
    const file = page.getByRole('button', { name: /^Fonte \d$/ })
    await expect(file).toHaveText(['Fonte 1'])
    await expect(page.getByRole('link', { name: 'Abrir no VLC' })).toHaveCount(
      0,
    )
    const above = async (locator: Locator) => (await locator.boundingBox())!.y
    expect(await above(app)).toBeLessThan(await above(file))
    await snap(page, info, 'blocked', page.locator('#player').locator('..'))
  })

  test('the last file left is blocked: the app still leads', async ({
    page,
  }) => {
    await loginAsBruno(page)
    await blockedFiles(page, { count: 2 })
    await playAt37(page)
    await expect(
      page.getByRole('link', { name: 'Continuar no app' }),
    ).toBeVisible()
    await expect(
      page.getByText('O serviço de debrid bloqueou 1 fonte deste título.'),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: /^Fonte \d$/ })).toHaveText([
      'Fonte 1',
    ])
  })

  test('with every file blocked, the page says so and hands nothing off', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    await blockedFiles(page, { all: true })
    await playAt37(page)
    const told = page.getByText(
      /^O serviço de debrid bloqueou todas as fontes deste título\./,
    )
    await expect(told).toBeVisible()
    // In the page: the bar's brand is a link named Finder too.
    await expect(
      page.getByRole('main').getByRole('link', { name: /Finder|no app|VLC/ }),
    ).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Fonte/ })).toHaveCount(0)
    await snap(page, info, 'all-blocked', page.locator('[data-player]'))
  })
})

test.describe('Continuar no app', () => {
  test.use(ANDROID_PHONE)
  test('opens the app at her place from the failure screen, and leaves no card on return (#3186)', async ({
    page,
    context,
  }) => {
    await loginAsBruno(page)
    await serveStableApk(context)
    await failAt37Minutes(page, 'tt9000101')
    await vlcLink(page)
    // The app is in the picture (#3777), and the rest is under it.
    await expect(page.locator('[data-player]').getByRole('link')).toHaveText([
      'Continuar no app',
    ])
    await expect(page.locator('#player').getByRole('link')).toHaveText([
      'Instalar o Finder',
      'Abrir no VLC',
    ])
    const issued = page.waitForResponse('**/api/tv/continuar')
    const opened = intentTried(page)
    await page.getByRole('link', { name: 'Continuar no app' }).click()
    const answer = await issued
    expect(answer.request().postDataJSON()).toMatchObject({
      film: 'tt9000101',
      position: 2220000,
    })
    const { handoff } = (await answer.json()) as { handoff: string }
    expect((await opened).url()).toContain(
      `//play/tt9000101?continuar=${handoff}`,
    )
    const back = await returnTo(context, '/filme/tt9000101')
    await reactHydrated(back.getByRole('button', { name: START }))
    await expect(back.getByText(/Continuar no app|expirou/)).toHaveCount(0)
    expect(
      await back.evaluate(() => JSON.stringify(localStorage)),
    ).not.toContain(handoff)
  })

  test('opens the app at this place from the player’s options (#3186)', async ({
    page,
  }, info) => {
    await loginAsBruno(page)
    const start = await filmPage(page)
    const video = await startFilm(page, start)
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause()
      v.currentTime = 13
    })
    await openPlayerPanel(page, 'Opções')
    const app = page
      .getByRole('dialog', { name: 'Opções' })
      .getByRole('link', { name: 'Continuar no app' })
    await expect(app).toBeVisible()
    await snap(page, info, 'options-app')
    const issued = page.waitForResponse('**/api/tv/continuar')
    await app.click()
    expect((await issued).request().postDataJSON()).toMatchObject({
      position: 13_000,
      paused: true,
    })
  })
})

// Both WebMs are video-only. Simulate Portuguese audio in the resolver
// for both files. The catalogue still supplies the episode's original.
async function episodeAudio(page: Page) {
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const json = (await response.json()) as { next?: number }
    if (!json.next) return route.fulfill({ response })
    await route.fulfill({ response, json: { ...json, audio: ['pt'] } })
  })
}

for (const [device, agent] of [
  ['phone', 'Android 14; Pixel 7 Mobile'],
  ['Android TV', 'Android 12; Android TV'],
  ['Fire TV', 'Android 9; AFTMM Build/PS'],
]) {
  test.describe(device, () => {
    test.use({ userAgent: `Mozilla/5.0 (Linux; ${agent}) Chrome/130.0` })

    test('only phones offer Finder after both episode sources fail', async ({
      page,
    }) => {
      await loginAsBruno(page)
      await page.goto('/serie/tt9050703')
      await browseSeason(page, 2)
      const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
      await reactHydrated(start)
      await episodeAudio(page)
      const { attempts, tested, resolved } = await failBothSources(page)
      await start.click()
      await expect(await vlcLink(page)).toBeVisible()
      expect(attempts).toEqual(['/fixture.webm', '/fixture-96.webm'])
      await expect
        .poll(() => tested.toSorted())
        .toEqual(['/fixture-96.webm', '/fixture.webm'])
      expect(resolved).toEqual([0, 1])
      const app = page.getByRole('link', { name: 'Continuar no app' })
      if (device !== 'phone') {
        await expect(app).toHaveCount(0)
        return
      }
      const fallback = encodeURIComponent(page.url() + '#player')
      await expect(app).toHaveAttribute(
        'href',
        `intent://play/tt9050703/2/1#Intent;scheme=finder;package=cloud.temestudo.finder.fixture;S.browser_fallback_url=${fallback};end`,
      )
      // Continuar no app (#2571): the tap holds her place on the server first.
      // The media link never leaves the browser, and this page stays.
      const issued = page.waitForResponse('**/api/tv/continuar')
      await app.click()
      const answer = await issued
      expect(answer.status()).toBe(200)
      const sent = answer.request().postDataJSON() as Record<string, unknown>
      expect(sent).toMatchObject({
        film: 'tt9050703',
        season: 2,
        episode: 1,
        paused: false,
      })
      expect(JSON.stringify(sent)).not.toMatch(/fixture|https?:/)
      expect(await answer.json()).toMatchObject({
        handoff: expect.stringMatching(/^[\w-]{32}$/),
      })
      await expect(await vlcLink(page)).toBeVisible()
    })
  })
}

test('a media error after playback keeps the pause and manual subtitles', async ({
  page,
}) => {
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const video = await startFilm(page, start)
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 13
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[1]?.mode))
    .toBe('showing')
  await video.evaluate(async (v: HTMLVideoElement) => {
    const changed = new Promise<void>((resolve) =>
      v.textTracks.addEventListener('change', () => resolve(), { once: true }),
    )
    v.textTracks[1]!.mode = 'disabled'
    v.textTracks[0]!.mode = 'showing'
    await changed
    v.src = 'data:video/webm,broken'
  })
  await choosePlaying(page)
  await video.evaluate((v: HTMLVideoElement) => {
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  })
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => [
        v.paused,
        v.currentTime,
        v.textTracks[0]?.mode,
      ]),
    )
    .toEqual([true, 13, 'showing'])
})

function updateAudio(video: Locator, language: string, length = 2) {
  return video.evaluate(
    (v: HTMLVideoElement, { tag, count }) => {
      const audio = (
        v as HTMLVideoElement & {
          audioTracks: EventTarget & ArrayLike<{ language: string }>
        }
      ).audioTracks
      Object.assign(audio, { length: count })
      audio[0]!.language = tag
      audio.dispatchEvent(new Event('change'))
      return v.textTracks[0]?.mode
    },
    { tag: language, count: length },
  )
}

async function verifyPlaybackPanels(
  page: Page,
  info: import('@playwright/test').TestInfo,
) {
  const video = page.getByLabel('Reprodução do filme')
  const paused = await video.evaluate((v: HTMLVideoElement) => v.paused)
  const tracks = page.getByRole('button', { name: 'Voz', exact: true })
  await tracks.click()
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  await snap(page, info, 'tracks', video.locator('..'))
  const audio = panel.getByRole('group', { name: 'Voz', exact: true })
  await audio.getByRole('radio', { name: /português/i }).press('Space')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode))
    .toBe('disabled')
  await audio.getByRole('radio', { name: /inglês/i }).check()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode))
    .toBe('showing')
  await page.keyboard.press('Escape')
  await expect(tracks).toBeFocused()
  await snap(page, info, 'film-info', video.locator('..'))
  await expect(video).toHaveJSProperty('paused', paused)
}

test('automatic subtitles follow audio across sources until manually enabled or disabled', async ({
  page,
}, info) => {
  await stubAudioTracks(page)
  await describedSources(page, [
    { next: 1, audio: ['pt-BR'] },
    { next: 2, audio: ['pt-BR'], ambiguousAudio: true },
  ])
  await loginAsBruno(page)
  await page.goto('/filme/tt9000102')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  const { switchSource, switchAudio, addSubtitles } = playbackTracks(page)
  expect(await addSubtitles(true)).toBe('showing')
  expect(await updateAudio(video, 'por')).toBe('disabled')
  expect(await updateAudio(video, 'und')).toBe('showing')
  expect(await updateAudio(video, 'und', 1)).toBe('disabled')
  expect(await updateAudio(video, 'en')).toBe('showing')
  await verifyPlaybackPanels(page, info)
  await switchSource('Fonte 2')
  expect(await addSubtitles()).toBe('showing')
  expect(await updateAudio(video, 'und', 1)).toBe('showing')
  expect(await updateAudio(video, 'en')).toBe('showing')
  expect(await switchAudio('pt')).toBe('disabled')
  expect(await switchAudio('en')).toBe('showing')
  expect(await switchAudio('pt')).toBe('disabled')
  for (const mode of ['showing', 'disabled'] as const) {
    await video.evaluate(async (v: HTMLVideoElement, choice) => {
      const changed = new Promise<void>((resolve) =>
        v.textTracks.addEventListener('change', () => resolve(), {
          once: true,
        }),
      )
      v.textTracks[0]!.mode = choice
      await changed
    }, mode)
    expect(await switchAudio('en')).toBe(mode)
    expect(await switchAudio('pt')).toBe(mode)
  }
  await switchSource('Fonte 1')
  expect(await addSubtitles()).toBe('disabled')
})

async function completeAndRewind(page: Page) {
  const video = page.getByLabel('Reprodução de T2E1')
  const reports = playbackRequests(page, 'assistida')
  await video.evaluate((v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = v.duration - 5
  })
  await expect(page.getByText('Episódio visto.')).toBeVisible()
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = v.duration - 1
  })
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) => v.duration - v.currentTime),
    )
    .toBe(1)
  expect(reports).toEqual([])
  const rewind = page.waitForResponse(
    (r) =>
      r.url().endsWith('/api/tv/posicao') &&
      r.request().postDataJSON().completed === false,
  )
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 0
  })
  expect(await (await rewind).json()).toMatchObject({ position: 0 })
  await expect(page.getByText('Episódio visto.')).toHaveCount(0)
}

async function openSeriesResult(page: Page) {
  await loginAsBruno(page)
  await page.goto('/explorar?tipo=serie')
  const poster = page.getByRole('link', { name: 'Estação Norte (2015)' })
  await reactHydrated(poster)
  await poster.click()
  const sheet = page.getByRole('dialog', { name: 'Série' })
  await expect(
    sheet.getByRole('heading', { name: 'Estação Norte' }),
  ).toBeVisible()
  await sheet.getByRole('link', { name: 'Abrir página' }).click()
  await expect(page).toHaveURL(/\/serie\/tt9050703$/u)
}

test('a search result leads to a playable episode on the series ficha', async ({
  page,
}, info) => {
  await episodeAudio(page)
  await serveWholeEpisode(page)
  await openSeriesResult(page)
  const html = await (await page.reload())!.text()
  await browseSeason(page, 2)
  const season = page.getByRole('list', { name: 'Temporada 2' })
  await snap(page, info, 'seasons', season.locator('../..'))
  expect(html).toMatch(/Reproduzir T[12]E[12]/u)
  expect(html).not.toContain('fixture.webm')
  const start = season.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(start)
  await page.route(
    '**/fixture.webm',
    (route) => route.fulfill({ contentType: 'video/webm', body: 'broken' }),
    { times: 1 },
  )
  const completions: unknown[] = []
  page.on('request', (request) => {
    if (
      request.url().endsWith('/api/tv/posicao') &&
      request.postDataJSON().completed
    )
      completions.push(request.postDataJSON().episodeId)
  })
  await start.click()
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await choosePlaying(page)
  await chooseSource(page, 'Fonte 1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThan(0)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true)
  await snap(page, info, 'episode', season)
  await completeAndRewind(page)
  await page.reload()
  await browseSeason(page, 2)
  await expect(season.getByText('Já visto', { exact: true })).toBeVisible()
  await browseSeason(page, 1)
  await expect(
    page
      .getByRole('list', { name: 'Temporada 1' })
      .getByText('Já visto', { exact: true }),
  ).toHaveCount(0)
  expect(completions).toEqual(['tt9050733'])
  await browseSeason(page, 2)
  await snap(page, info, 'watched', season.locator('../..'))
})

async function playEpisode(page: Page) {
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 2)
  const start = page.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T2E1')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return video
}

test('a real minute-long file is rejected before the next full episode plays', async ({
  page,
}) => {
  await loginAsBruno(page)
  await keepPositionsInPage(page)
  await episodeAudio(page)
  await page.addInitScript(() => {
    document.addEventListener(
      'durationchange',
      (event) => {
        const video = event.target
        if (video instanceof HTMLVideoElement && video.duration === 60)
          document.documentElement.dataset.shortEpisode = 'seen'
      },
      true,
    )
  })
  const attempts: number[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/tv/resolver')) return
    const body = request.postDataJSON() as Asked & { list?: boolean }
    if (!body.list) attempts.push(body.from)
  })
  // Leave the first file at its real 60s. Only the fallback is a full episode.
  await page.route('**/fixture-96.webm', (route) =>
    route.continue({ url: new URL('/long.webm', route.request().url()).href }),
  )
  const video = await playEpisode(page)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.duration))
    .toBe(2520)
  await expect(page.locator('html')).toHaveAttribute(
    'data-short-episode',
    'seen',
  )
  expect(attempts).toEqual([0, 1])
})

test('the home shelf resumes the same episode at the confirmed seek', async ({
  page,
  context,
}, info) => {
  await loginAsBruno(page)
  // Start away from 0:23, so a retry over the same data seeks there again.
  await saveEpisodePosition(page, context, 5000)
  await serveWholeEpisode(page)
  const video = await playEpisode(page)
  const failed = page.waitForEvent(
    'requestfailed',
    (request) =>
      request.url().endsWith('/api/tv/posicao') &&
      request.postDataJSON().position === 23000,
  )
  let disconnected = true
  await page.route('**/api/tv/posicao', (route) =>
    disconnected && route.request().postDataJSON().position === 23000
      ? route.abort()
      : route.continue(),
  )
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tv/posicao') &&
      response.request().postDataJSON().position === 23000,
  )
  await video.evaluate(async (v: HTMLVideoElement) => {
    v.pause()
    v.currentTime = 23
    await new Promise((resolve) =>
      v.addEventListener('seeked', resolve, { once: true }),
    )
  })
  const interrupted = (await failed).postDataJSON()
  disconnected = false
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const reply = await saved
  expect(reply.ok()).toBe(true)
  expect(reply.request().postDataJSON()).toEqual(interrupted)
  await page.goto('/')
  await snap(page, info, 'resume-home')
  // The Finder's card in Continuar assistindo (#2027) opens the series at
  // the episode, which resumes at the saved seek. Its name also says "Já vi"
  // once another test watched an episode of hers on this server.
  const resume = page
    .getByRole('region', { name: 'Continuar assistindo' })
    .getByRole('link', { name: /^Estação Norte \(\d{4}\),(?: Já vi,)? T2E1,/ })
  await reactHydrated(resume)
  await resume.click()
  await expect(video).toBeVisible()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThanOrEqual(23)
  await snap(page, info, 'resumed', video.locator('../..'))
})

for (const detached of [false, true]) {
  test(
    'closing the tab saves the last seek while the pause response is pending' +
      (detached ? ' after media unload' : ''),
    async ({ page, context }) => {
      await loginAsBruno(page)
      const origin = new URL(page.url()).origin
      const position = async (update = {}) => {
        const reply = await context.request.post(origin + '/api/tv/posicao', {
          headers: { origin },
          data: {
            household: 'casa-do-bruno',
            person: 'bruno',
            film: 'tt9050703',
            season: 2,
            episode: 1,
            episodeId: 'tt9050733',
            ...update,
          },
        })
        expect(reply.ok()).toBe(true)
        return reply.json()
      }
      const { revisions } = await position()
      await position({ position: detached ? 23000 : 17000, revisions })
      await serveWholeEpisode(page)
      const video = await playEpisode(page)
      await closeDuringPause(page, video, '/api/tv/posicao', detached)
      await expect.poll(async () => (await position()).position).toBe(31000)
    },
  )
}

test('offline playback appears once in another device’s history and resumes on the web', async ({
  page,
}) => {
  const household = 'casa-do-bruno'
  const person = 'bruno'
  const { deviceToken } = await engineRun((engine) =>
    engine.run(pairTv(household), { owner: person }),
  )
  const film = 'tt9000103'
  const day = '2026-11-10'
  const at = Date.parse(day + 'T19:00Z')
  const send = async (data: object) => {
    const response = await page.request.post('/api/tv/sincronizar', {
      headers: { Authorization: 'Bearer ' + deviceToken },
      data: { person, day, film, ...data },
    })
    expect(response.ok()).toBe(true)
  }
  const watched = {
    id: crypto.randomUUID(),
    position: 0,
    completed: true,
    rating: 9,
    at,
  }
  await send(watched)
  await send({ id: crypto.randomUUID(), position: 18000, at: at + 60000 })
  await send(watched)
  await loginAsBruno(page)
  await page.goto('/filme/' + film)
  await expect(
    page.getByRole('button', { name: 'Continuar de 0:18' }),
  ).toBeVisible()
  await page.goto('/diario')
  await expect(
    page.getByRole('button', { name: /^Cidade de Vidro.*4,5 de 5 estrelas/ }),
  ).toHaveCount(1)
  const { seen } = await engineRun((engine) => engine.run(personView(person)))
  expect(
    seen.filter((e) => e.film === film && e.source === 'Finder TV'),
  ).toMatchObject([{ watched: day, rating: 4.5 }])
})

async function preferOtherHouseholdForNextEpisode() {
  const { household } = await engineRun((engine) =>
    engine.run(createHousehold({ name: 'Outra sala', members: ['iara'] }), {
      owner: 'bruno',
    }),
  )
  const target = { episode: 'tt9050733', season: 2, number: 1 }
  const access = { household }
  const owner = { owner: 'bruno' }
  const { revisions } = await engineRun((engine) =>
    engine.run(
      tvPosition(access, ['bruno'], 'tt9050703', undefined, undefined, target),
      owner,
    ),
  )
  await engineRun((engine) =>
    engine.run(
      tvPosition(access, ['bruno'], 'tt9050703', 23000, revisions, target),
      owner,
    ),
  )
}

test('a gap requires a deliberate skip even with autoplay enabled @layout', async ({
  page,
}, info) => {
  await serveWholeEpisode(page)
  await loginAsBruno(page)
  await page.clock.install()
  // The synthetic gap's writes never reach Bruno's shared history.
  await keepPositionsInPage(page)
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    if (json.nextEpisode?.code === 'T2E1')
      json.nextEpisode.missing = { code: 'T1E3', episode: 'tt9050799' }
    await route.fulfill({ response, json })
  })
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  await video.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.currentTime = v.duration
  })
  const skip = page.getByRole('button', { name: 'Pular para T2E1' })
  await expect(skip).toBeVisible()
  await page.clock.runFor(11000)
  await expect(video).toBeVisible()
  await snap(page, info, 'episode-gap', video.locator('..'))
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(skip).toBeHidden()
  // Beside the picture's controls on a phone, it would cover them.
  const discuss = page.getByRole('button', { name: 'Comentar T1E2' })
  await expect(discuss).toBeVisible({
    visible: info.project.name !== 'mobile',
  })
  await snap(page, info, 'gap-cancelled', video.locator('..'))
  await wholePlayer(page)
  const next = page.getByRole('button', { name: 'Próximo episódio' })
  if (info.project.name === 'mobile') await next.tap()
  else {
    await video.hover()
    await next.click()
  }
  await skip.click()
  await expect(page.getByLabel('Reprodução de T2E1')).toBeVisible()
})

test('episode countdown cancels, then advances once across seasons on replay', async ({
  page,
}, info) => {
  await preferOtherHouseholdForNextEpisode()
  await serveWholeEpisode(page)
  await loginAsBruno(page)
  await page.clock.install()
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  const end = async () => {
    await video.evaluate(async (v: HTMLVideoElement) => {
      await v.play()
      v.currentTime = v.duration
    })
    await expect(page.getByText('Episódio visto.')).toBeVisible()
  }
  await end()
  const cancel = page.getByRole('button', { name: 'Cancelar' })
  const seasons = page
    .getByRole('list', { name: 'Temporada 1' })
    .locator('../..')
  await snap(page, info, 'countdown', seasons)
  await expect(cancel).toBeVisible()
  await cancel.click()
  await page.clock.runFor(11000)
  await expect(video).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Reproduzir agora T2E1' }),
  ).toBeVisible()
  const requests = playbackRequestsForNext(page)
  await end()
  await expect(cancel).toBeVisible()
  await page.clock.runFor(11000)
  const next = page.getByLabel('Reprodução de T2E1')
  await expect(next).toBeVisible()
  await next.evaluate(async (v: HTMLVideoElement) => {
    await v.play()
    v.currentTime = v.duration
  })
  await expect(page.getByText('Episódio visto.')).toBeVisible()
  await expect(cancel).toHaveCount(0)
  expect(requests).toEqual([
    ['resolver', 'casa-do-bruno'],
    ['posicao', 'casa-do-bruno'],
    ['posicao', 'casa-do-bruno'],
  ])
})

// The recorded IntroDB markers describe the one-minute release. Keep
// its recap and intro, and place the credits in the final minute of long.webm.
async function fullEpisodeMarkers(page: Page) {
  await serveWholeEpisode(page)
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    for (const key of ['recap', 'intro', 'credits']) {
      const marker = json.markers?.[key]
      if (marker?.source !== 'introdb' || marker.duration !== 60) continue
      marker.duration = 2520
      if (key === 'credits') {
        marker.start = 2460
        marker.end = 2520
      }
    }
    return route.fulfill({ response, json })
  })
}

test('IntroDB markers skip the recap and the intro and start the countdown at the credits; an episode without them shows nothing', async ({
  page,
}, info) => {
  await fullEpisodeMarkers(page)
  await loginAsBruno(page)
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  const at = (seconds: number) =>
    video.evaluate(async (v: HTMLVideoElement, s) => {
      v.muted = true
      await v.play()
      v.currentTime = s
    }, seconds)
  const time = () => video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const recap = page.getByRole('button', { name: 'Pular resumo' })
  const intro = page.getByRole('button', { name: 'Pular abertura' })
  await at(1)
  await snap(page, info, 'skip-recap', video.locator('..'))
  await recap.click()
  await expect(recap).toHaveCount(0)
  expect(await time()).toBeGreaterThanOrEqual(8.5)
  await at(12)
  await intro.click()
  await expect(intro).toHaveCount(0)
  expect(await time()).toBeGreaterThanOrEqual(30)
  await at(2461)
  const countdown = page
    .getByRole('status')
    .filter({ hasText: /Próximo episódio/u })
  await expect(countdown).toContainText(/Próximo episódio em \d+ s/u)
  await snap(page, info, 'credits-countdown', video.locator('..'))
  expect(await video.evaluate((v: HTMLVideoElement) => v.ended)).toBe(false)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await at(0)
  await expect(countdown).toHaveCount(0)

  await page.goto('/serie/tt9050703')
  await browseSeason(page, 2)
  const second = page.getByRole('button', { name: 'Reproduzir T2E1' })
  await reactHydrated(second)
  await second.click()
  const unmarked = page.getByLabel('Reprodução de T2E1')
  for (const seconds of [1, 12, 2461]) {
    await unmarked.evaluate(async (v: HTMLVideoElement, s) => {
      v.muted = true
      await v.play()
      v.currentTime = s
    }, seconds)
    await expect(recap).toHaveCount(0)
    await expect(intro).toHaveCount(0)
  }
  await expect(countdown).toHaveCount(0)
})

function playbackRequestsForNext(page: Page) {
  const requests: string[][] = []
  page.on('request', (r) => {
    const action = r.url().split('/').at(-1)
    if (
      (action === 'resolver' || action === 'posicao') &&
      r.postDataJSON().episodeId === 'tt9050733'
    )
      requests.push([action, r.postDataJSON().household])
  })
  return requests
}

test('auto-skip jumps past the recap and intro without a tap', async ({
  page,
}) => {
  await fullEpisodeMarkers(page)
  await loginAsBruno(page)
  await page.goto('/reproducao')
  await page
    .getByRole('checkbox', {
      name: 'Pular aberturas e resumos automaticamente',
    })
    .check()
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução de T1E2')
  for (const [inside, end] of [
    [1, 8.5],
    [12, 30],
  ] as const) {
    await video.evaluate(async (v: HTMLVideoElement, seconds) => {
      v.muted = true
      await v.play()
      v.currentTime = seconds
    }, inside)
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThanOrEqual(end)
  }
})

test('disabling autoplay leaves the next episode available manually', async ({
  page,
}, info) => {
  await serveWholeEpisode(page)
  await loginAsBruno(page)
  await page.goto('/reproducao')
  await page
    .getByRole('checkbox', {
      name: 'Reproduzir o próximo episódio automaticamente',
    })
    .uncheck()
  await expect(page.getByText('Preferências salvas.')).toBeVisible()
  await page.goto('/serie/tt9050703')
  await browseSeason(page, 1)
  const start = page.getByRole('button', { name: 'Reproduzir T1E2' })
  await reactHydrated(start)
  await start.click()
  await page
    .getByLabel('Reprodução de T1E2')
    .evaluate(async (v: HTMLVideoElement) => {
      await v.play()
      v.currentTime = v.duration
    })
  const manual = page.getByRole('button', { name: 'Reproduzir agora T2E1' })
  await expect(manual).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancelar' })).toHaveCount(0)
  await snap(
    page,
    info,
    'manual',
    page.getByRole('list', { name: 'Temporada 1' }).locator('../..'),
  )
  await manual.click()
  await expect(page.getByLabel('Reprodução de T2E1')).toBeVisible()
})

/** A Casa without Real-Debrid as the server answers it: the ranked torrents
 * to a browser, the chosen one to a device with its own engine (the
 * resolver's side is in engine.test.ts; its addons are on the network). */
async function torrentOnlyCasa(page: Page) {
  const hash = 'e8f4646f2f9980f97838b1cea2a709aeea44a530'
  const trackers = ['udp://tracker.example:1337/announce']
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as { torrents?: boolean }
    if (body.torrents)
      return route.fulfill({
        json: {
          torrent: { infoHash: hash, fileIdx: 0, trackers },
          next: 1,
          sources: [48],
        },
      })
    return route.fulfill({
      status: 422,
      json: {
        error: 'torrent_only',
        torrents: [
          {
            next: 1,
            magnet: 'magnet:?xt=urn:btih:' + hash,
            resolution: 1080,
            audio: ['pt-BR'],
            filename: 'As.Horas.Lentas.2021.1080p.mkv',
          },
        ],
      },
    })
  })
  return { hash, trackers }
}

test('without Real-Debrid, the web plays a torrent through the engine on this computer, or says how to install it', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const { hash, trackers } = await torrentOnlyCasa(page)
  let engine = false
  const created: unknown[] = []
  const origins: (string | null)[] = []
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
    const url = new URL(route.request().url())
    const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
    if (!engine || url.port !== '11471') return route.abort('connectionrefused')
    if (url.pathname === '/filmes')
      return route.fulfill({
        headers: cors,
        json: { service: 'filmes-motor', version: '0.1.0', ready: true },
      })
    if (url.pathname === `/${hash}/create`) {
      created.push(route.request().postDataJSON())
      return route.fulfill({
        headers: cors,
        json: { files: [{ name: 'As.Horas.Lentas.2021.webm' }] },
      })
    }
    if (url.pathname === `/${hash}/0`) {
      origins.push(await route.request().headerValue('origin'))
      const clip = readFileSync(new URL('fixture.webm', import.meta.url))
      return route.fulfill({
        headers: { ...cors, 'content-type': 'video/webm' },
        body: clip,
      })
    }
    return route.fulfill({ headers: cors, json: {} })
  })

  await page.goto('/filme/tt9000104')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  await expect(
    page.getByText(/Este título não abre direto neste navegador/),
  ).toBeVisible()
  // Playwright's desktop Chrome says Windows: its installer alone.
  await expect(
    page.getByRole('link', { name: 'Baixar para Windows' }),
  ).toHaveAttribute(
    'href',
    /\/releases\/download\/motor-v[\d.]+\/filmes-motor-windows-amd64\.msi$/,
  )
  await expect(page.getByRole('link', { name: /Linux/ })).toHaveCount(0)
  await snap(page, info, 'install-motor')

  await page.route('https://github.com/**/filmes-motor-*', (route) =>
    route.fulfill({
      headers: { 'content-disposition': 'attachment' },
      body: 'msi',
    }),
  )
  await page.getByRole('link', { name: 'Instalar o Motor do filmes' }).click()
  await expect(motorCard(page).getByRole('status')).toContainText(
    'este título começa sozinho',
  )
  await snap(page, info, 'installing-motor')
  // Installed: the title starts with no other press (#4919).
  engine = true
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  expect(created).toEqual([
    {
      torrent: { infoHash: hash },
      peerSearch: {
        sources: ['tracker:' + trackers[0], 'dht:' + hash],
        min: 40,
        max: 150,
      },
      guessFileIdx: false,
    },
  ])
  expect(origins[0]).toBe(new URL(page.url()).origin)
})

/** Three Fontes on the torrent list (#2639): the browser reaches none, and
 * the one she tries comes back with `chosen` as its reason. */
const fonteTorrents = (chosen?: string) =>
  [
    'Estacao.Norte.S01E02.DUAL.1080p.WEBRip.x265-CLARAO.mkv',
    'Estacao.Norte.S01E02.DUAL-AUDIO.GER-ENG.1080p.WEB.h264.mkv',
    'Estacao.Norte.S01E02.720p.WEB.h264.mp4',
  ].map((filename, i) => ({
    next: i + 1,
    magnet: 'magnet:?xt=urn:btih:' + String(i + 1).repeat(40),
    resolution: i < 2 ? 1080 : 720,
    audio: i < 2 ? ['de', 'en'] : [],
    filename,
    reason: chosen && i === 1 ? chosen : 'peers',
  }))

/** Answers the torrent list, holding the Fonte she taps until `release`. */
async function holdFonteResolver(page: Page) {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as { manual?: boolean }
    if (body.manual) await held
    return route.fulfill({
      status: 422,
      json: {
        error: 'torrent_only',
        torrents: fonteTorrents(body.manual ? 'format' : undefined),
      },
    })
  })
  return () => release()
}

test(
  'a Fonte tapped on the torrent list tries in the player and says why it did not play (#2639)',
  { tag: '@layout' },
  async ({ page }, info) => {
    await loginAsBruno(page)
    const release = await holdFonteResolver(page)
    await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
      route.abort('connectionrefused'),
    )
    await page.goto('/filme/tt9000104')
    const start = page.getByRole('button', {
      name: /^(Assistir filme|Continuar de )/u,
    })
    await reactHydrated(start)
    await start.click()
    await page.getByText('Trocar fonte').click()
    await snap(page, info, 'fonte-list', page.locator('#player'))
    const fonte = page.getByRole('button', { name: /Fonte 2/ })
    await expect(fonte).toContainText('áudio em alemão e inglês')
    await expect(page.getByRole('button', { name: /Fonte 3/ })).toContainText(
      'áudio não informado',
    )
    await expect(fonte).toContainText(
      'Sem conexão com esta fonte pelo navegador',
    )
    await expect(
      page.getByRole('link', { name: 'Abrir em app de torrent' }).nth(1),
    ).toHaveAttribute('href', 'magnet:?xt=urn:btih:' + '2'.repeat(40))
    // By keyboard as by touch: the Fonte is a button.
    await fonte.focus()
    await page.keyboard.press('Enter')
    await expect(fonte).toHaveAttribute('aria-pressed', 'true')
    await expect(fonte).toHaveAttribute('aria-busy', 'true')
    await snap(page, info, 'fonte-loading', page.locator('#player'))
    release()
    await expect(
      page.getByRole('alert').filter({ hasText: 'Fonte 2 ·' }),
    ).toHaveText('Fonte 2 · Formato não suportado neste navegador')
    await expect(fonte).not.toHaveAttribute('aria-busy', 'true')
    await snap(page, info, 'fonte-failed', page.locator('#player'))
  },
)

test('when the Casa’s debrid refuses, the web asks for independent sources and does not claim the Casa has none (#2568)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const asked: { independent?: boolean }[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    asked.push(route.request().postDataJSON() as { independent?: boolean })
    return route.fulfill({
      status: 422,
      json: {
        error: 'torrent_only',
        debrid: 'provider_denied',
        torrents: [
          {
            next: 1,
            magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40),
            resolution: 1080,
            audio: ['pt-BR'],
            filename: 'Mare.Baixa.2015.1080p.mkv',
          },
        ],
      },
    })
  })
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  await page.goto('/filme/tt9000102')
  // Earlier tests may leave Bruno a resume point on this film.
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de )/u,
  })
  await reactHydrated(start)
  await start.click()
  // An explicit refusal explains what she can check in the Casa (#4669).
  // The Motor is still offered as another way to play the film.
  const outcome = page.getByRole('alert').filter({
    hasText: 'O serviço de debrid recusou o acesso da conta ou da rede.',
  })
  await expect(outcome).toBeVisible()
  await expect(outcome).toContainText('Confira a conta na Casa.')
  await expect(
    page.getByRole('link', { name: 'Instalar o Motor do filmes' }),
  ).toBeVisible()
  expect(asked[0]?.independent).toBe(true)
})

/** The Motor on this computer, as the browser sees it: it plays the torrent
 * and has two frames of whatever file it is asked about. */
async function motorWithFrames(page: Page, hash: string) {
  const sheets: URLSearchParams[] = []
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
    const url = new URL(route.request().url())
    const headers = {
      'access-control-allow-origin': new URL(page.url()).origin,
    }
    if (url.port !== '11471') return route.abort('connectionrefused')
    if (url.pathname === '/filmes/thumbnails') {
      sheets.push(url.searchParams)
      return route.fulfill({
        headers,
        json: { key: 'k1', interval: 1, count: 2, ready: [0, 1], done: true },
      })
    }
    if (url.pathname.startsWith('/filmes/thumbnails/k1/'))
      return route.fulfill({
        headers: { ...headers, 'content-type': 'image/svg+xml' },
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="90" fill="#c84"/></svg>',
      })
    if (url.pathname === `/${hash}/0`)
      return route.fulfill({
        headers: { ...headers, 'content-type': 'video/webm' },
        body: readFileSync(new URL('fixture.webm', import.meta.url)),
      })
    const json =
      url.pathname === '/filmes'
        ? { service: 'filmes-motor', version: '0.1.0', ready: true }
        : { files: [{ name: 'As.Horas.Lentas.2021.webm' }] }
    return route.fulfill({ headers, json })
  })
  return sheets
}

/** Plays the film and points at the seek bar, which holds the slider (the
 * slider itself has no size). */
async function playAndPoint(page: Page, film: string) {
  await page.goto('/filme/' + film)
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  const bar = page.getByRole('slider', { name: 'Buscar' }).locator('xpath=..')
  await bar.hover({ position: { x: 120, y: 12 } })
  return { video, bar, frame: page.locator('[data-seek-thumbnail] img') }
}

test('scrubbing shows the Motor’s frames for a torrent and then a Real-Debrid link, and only the time without it', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const asked: string[] = []
  page.on('request', (request) => {
    if (/^http:\/\/127\.0\.0\.1:1147[01]\//.test(request.url()))
      asked.push(request.url())
  })

  // A Real-Debrid link, and this browser never found the Motor: only the
  // time, and the loopback is not touched (Chrome would ask the person).
  let shown = await playAndPoint(page, 'tt9000102')
  await expect(shown.bar.getByRole('status')).toHaveText(/\d:\d\d/)
  await expect(shown.frame).toHaveCount(0)
  await snap(page, info, 'scrub-time-only')
  expect(asked).toEqual([])

  // A torrent through the Motor: its frames over the time.
  const { hash } = await torrentOnlyCasa(page)
  const sheets = await motorWithFrames(page, hash)
  shown = await playAndPoint(page, 'tt9000104')
  await expect(shown.frame).toBeVisible()
  await expect(shown.frame).toHaveAttribute(
    'src',
    /\/filmes\/thumbnails\/k1\/\d\.jpg$/,
  )
  await snap(page, info, 'scrub-thumbnail')
  // The frame stays through a drag, over where she goes (#3762).
  const pointer = await barPointer(page, shown.video, false)
  await pointer.press(5)
  await pointer.move(50)
  await expect(shown.bar.getByRole('status')).toHaveText(/^0:\d\d$/)
  await expect(shown.frame).toBeVisible()
  await snap(page, info, 'drag-thumbnail')
  await pointer.release()
  expect(sheets[0]?.get('src')).toBe(`http://127.0.0.1:11471/${hash}/0`)

  // The Motor found once, a Real-Debrid link gets frames from it too: the
  // Motor reads the link on this computer.
  await page.unroute('**/api/tv/resolver')
  shown = await playAndPoint(page, 'tt9000102')
  await expect(shown.frame).toBeVisible()
  const link = await shown.video.evaluate((v: HTMLVideoElement) => v.currentSrc)
  expect(sheets.at(-1)?.get('src')).toBe(link)
  expect(link).not.toContain('127.0.0.1')
})

const hlsFixture = (file: string) =>
  readFileSync(new URL('fixture-hls/' + file, import.meta.url))

/** What the page asks the resolver. */
type Asked = {
  from: number
  browser?: boolean
  torrents?: boolean
  motor?: boolean
  remux?: boolean
}

/** A Casa with Real-Debrid whose only files are MKVs with DTS: a browser is
 * told each needs the remux (#1940). `files` are the links Real-Debrid
 * gives, in the server's order. */
async function mkvOnlyCasa(page: Page, files: string[]) {
  const asked: Pick<Asked, 'from' | 'browser' | 'motor' | 'remux'>[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const { from, browser, motor, remux } = route
      .request()
      .postDataJSON() as Asked
    asked.push({ from, browser, motor, remux })
    const body = { from }
    const url = files[body.from]
    if (!url)
      return route.fulfill({ status: 404, json: { error: 'no_source' } })
    return route.fulfill({
      json: {
        url,
        manualFallback: true,
        remux: true,
        next: body.from + 1,
        sources: files.map((_, i) => i + 1),
      },
    })
  })
  return asked
}

const masterPlaylist = (subtitles: boolean) =>
  '#EXTM3U\n' +
  (subtitles
    ? '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Portuguese",LANGUAGE="pt-BR",DEFAULT=YES,AUTOSELECT=YES,URI="text.m3u8"\n'
    : '') +
  '#EXT-X-STREAM-INF:BANDWIDTH=300000,CODECS="avc1.64000c,mp4a.40.2"' +
  (subtitles ? ',SUBTITLES="s"' : '') +
  '\nmedia.m3u8\n'

/** The Motor with its ffmpeg on the loopback: it remuxes to HLS (the
 * fixture's H.264 and AAC playlist) the file it is given. Gives the files it
 * was asked to remux. */
async function remuxingMotor(page: Page, subtitles = false) {
  const relayed: string[] = []
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, async (route) => {
    const url = new URL(route.request().url())
    const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
    if (url.port !== '11471') return route.abort('connectionrefused')
    if (url.pathname === '/filmes')
      return route.fulfill({
        headers: cors,
        json: { service: 'filmes-motor', ready: true, remux: true },
      })
    const hls = /^\/hlsv2\/(\w+)(?:\/(.+))?$/.exec(url.pathname)
    if (!hls) return route.abort()
    if (route.request().method() === 'DELETE')
      return route.fulfill({ headers: cors, status: 204 })
    if (hls[2] === 'master.m3u8') {
      relayed.push(url.searchParams.get('mediaURL') ?? '')
      return route.fulfill({
        headers: { ...cors, 'content-type': 'application/vnd.apple.mpegurl' },
        body: masterPlaylist(subtitles),
      })
    }
    return route.fulfill({ headers: cors, body: hlsFixture(hls[2] ?? '') })
  })
  return relayed
}

test('with the Motor, an MKV with DTS from Real-Debrid plays through its HLS remux, with sound', async ({
  page,
}) => {
  await loginAsBruno(page)
  const file = 'https://rd.example/d/ABC/As.Horas.Lentas.2021.1080p.DTS.mkv'
  const asked = await mkvOnlyCasa(page, [file])
  const relayed = await remuxingMotor(page)
  // No video byte reaches the site's server: only the Motor reads the file.
  const toSite: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (
      url.origin === new URL(page.url()).origin &&
      /\.(mkv|m4s|m3u8)$/.test(url.pathname)
    )
      toSite.push(url.pathname)
  })
  await page.goto('/filme/tt9000302')
  const start = page.getByRole('button', { name: 'Assistir filme' })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(1)
  await expect
    .poll(() =>
      video.evaluate(
        (v) =>
          (v as HTMLVideoElement & { webkitAudioDecodedByteCount: number })
            .webkitAudioDecodedByteCount,
      ),
    )
    .toBeGreaterThan(0)
  expect(relayed).toEqual([file])
  expect(asked).toEqual([{ from: 0, browser: true }])
  expect(toSite).toEqual([])
  // The next play asks beside the Motor from the start (#2763).
  await page.goto('/filme/tt9000302')
  const again = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(again)
  await again.click()
  await expect
    .poll(() => asked.at(-1))
    .toEqual({
      from: 0,
      motor: true,
      remux: true,
    })
})

test('a browser that found the Motor before asks for torrents too from the start, and plays without them while it is off (#2763)', async ({
  page,
}) => {
  await loginAsBruno(page)
  const { hash } = await torrentOnlyCasa(page)
  await motorWithFrames(page, hash)
  const { video } = await playAndPoint(page, 'tt9000104')
  const source = () => video.evaluate((v: HTMLVideoElement) => v.currentSrc)
  expect(await source()).toBe(`http://127.0.0.1:11471/${hash}/0`)

  // A Casa with a debrid: the torrent ranks ahead beside the Motor.
  const asked: Asked[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    const body = route.request().postDataJSON() as Asked
    asked.push(body)
    if (!body.torrents) return route.fallback()
    return route.fulfill({
      json: {
        torrent: { infoHash: hash, fileIdx: 0, trackers: [] },
        next: 1,
        sources: [1, 2],
      },
    })
  })
  await playAndPoint(page, 'tt9000104')
  expect(asked[0]).toMatchObject({ from: 0, torrents: true, motor: true })
  expect(asked[0]).not.toHaveProperty('browser')
  expect(await source()).toBe(`http://127.0.0.1:11471/${hash}/0`)

  // The Motor off: the page asks as one without it.
  await page.unroute(/^http:\/\/127\.0\.0\.1:1147[01]\//)
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  asked.length = 0
  await page.goto('/filme/tt9000104')
  const again = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(again)
  await again.click()
  await expect.poll(() => asked.length).toBeGreaterThan(0)
  expect(asked[0]).toMatchObject({ from: 0, browser: true })
  expect(asked[0]).not.toHaveProperty('motor')
})

test('a provider outage pauses replacement of a silent file until the viewer retries', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const requests: number[] = []
  await page.route('**/api/tv/resolver', async (route) => {
    requests.push(route.request().postDataJSON().from)
    if (requests.length === 2)
      return route.fulfill({
        status: 502,
        json: { error: 'provider_unavailable' },
      })
    return route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/fixture.webm`,
        next: requests.length === 1 ? 1 : 2,
        sources: [1, 2],
        manualFallback: true,
        remux: requests.length === 1,
      },
    })
  })
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const said = page.getByText(/O serviço de debrid não respondeu/)
  await expect(said).toBeVisible()
  await expect(page.getByText(/HTTP \d/)).toHaveCount(0)
  await snap(page, info, 'outage', said.locator('..'))
  expect(requests).toEqual([0, 1])
  await expect(page.getByRole('button', { name: 'Fonte 1' })).toHaveCount(0)
  await page.evaluate(() => {
    document.addEventListener(
      'seeking',
      (event) => {
        if (event.target instanceof HTMLVideoElement)
          event.target.dataset.resumedAt = String(event.target.currentTime)
      },
      { capture: true, once: true },
    )
  })
  await page.getByRole('button', { name: 'Tentar novamente' }).click()
  const resumed = page.getByLabel('Reprodução do filme')
  await expect
    .poll(async () => Number(await resumed.getAttribute('data-resumed-at')))
    .toBeGreaterThan(2)
  expect(requests).toHaveLength(3)
})

test('without the Motor, an MKV the browser plays silent falls back once, then hands off to VLC', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const files = [
    'https://rd.example/d/1/As.Horas.Lentas.2021.1080p.DTS.mkv',
    'https://rd.example/d/2/As.Horas.Lentas.2021.720p.AC3.mkv',
  ]
  const asked = await mkvOnlyCasa(page, files)
  await page.route(/^http:\/\/127\.0\.0\.1:1147[01]\//, (route) =>
    route.abort('connectionrefused'),
  )
  // Chrome opens these, with no audio it can decode.
  await page.route('https://rd.example/**', (route) =>
    route.fulfill({
      contentType: 'video/webm',
      body: readFileSync(new URL('fixture.webm', import.meta.url)),
    }),
  )
  await page.goto('/filme/tt9000303')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  // Each silent file must play for two seconds. Observe the automatic
  // switch before waiting for the second file's handoff.
  await expect.poll(() => asked.map((a) => a.from)).toEqual([0, 1])
  await expect(await vlcLink(page)).toHaveAttribute('href', 'vlc://' + files[1])
  expect(asked.map((a) => a.from)).toEqual([0, 1])
  await expect(
    motorCard(page).getByRole('link', { name: 'Baixar para Windows' }),
  ).toBeVisible()
  await snap(page, info, 'handoff-mkv', page.locator('#player').locator('..'))
  const pick = page.waitForRequest('**/api/tv/resolver')
  await page.getByRole('button', { name: 'Fonte 1', exact: true }).click()
  expect((await pick).postDataJSON()).toMatchObject({
    from: 0,
    manual: true,
    failedFiles: [],
  })
  await expect(await vlcLink(page)).toHaveAttribute('href', 'vlc://' + files[0])
  expect(asked.map((a) => a.from)).toEqual([0, 1, 0])
})

async function episodePlaylist(page: Page) {
  const headers = { 'access-control-allow-origin': new URL(page.url()).origin }
  const playlist = (body: string) => ({
    headers,
    contentType: 'application/vnd.apple.mpegurl',
    body,
  })
  await page.route('**/text.m3u8', (route) =>
    route.fulfill(
      playlist(
        '#EXTM3U\n#EXT-X-TARGETDURATION:1430\n#EXTINF:1430,\ntext.vtt\n#EXT-X-ENDLIST\n',
      ),
    ),
  )
  // Only the first segment is available at startup.
  const rest = Array.from(
    { length: 237 },
    (_, index) => '#EXTINF:6,\nsegment' + (index + 1) + '.m4s\n',
  ).join('')
  const media = hlsFixture('media.m3u8')
    .toString()
    .replace('#EXT-X-ENDLIST', rest + '#EXT-X-ENDLIST')
  await page.route('**/media.m3u8', (route) => route.fulfill(playlist(media)))
}

for (const dry of [false, true]) {
  test(`a known Motor opens a slow episode fragment or recovers once (dry=${dry})`, async ({
    page,
  }) => {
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
    const original = 'https://example.invalid/original.mkv'
    await page.route(original, (route) => route.fulfill({ status: 404 }))
    const relayed = await remuxingMotor(page, true)
    const asked: number[] = []
    await page.route('**/api/tv/resolver', async (route) => {
      const body = route.request().postDataJSON() as Asked & {
        requestedAudio?: string
      }
      asked.push(body.from)
      const response = await route.fetch()
      expect(response.ok()).toBe(true)
      const actual = (await response.json()) as { originalAudio: string[] }
      expect(body.requestedAudio).toBe(
        body.from ? actual.originalAudio[0] : undefined,
      )
      // Keep the real viewer, file order and recovery. Only the first file
      // needs a remux. Both clips stand in for the title's original audio.
      return route.fulfill({
        response,
        json: {
          ...actual,
          audio: actual.originalAudio,
          ...(!body.from && { url: original, remux: true }),
        },
      })
    })
    const cors = { 'access-control-allow-origin': new URL(page.url()).origin }
    await page.route('**/filmes', (route) =>
      route.fulfill({
        headers: cors,
        json: {
          service: 'filmes-motor',
          ready: true,
          remux: true,
          episodes: dry,
          matroska: true,
        },
      }),
    )
    let refused = 0
    await page.route('**/filmes/episodes', (route) => {
      refused++
      return route.fulfill({ headers: cors, status: 422 })
    })
    await episodePlaylist(page)
    await page.route('**/segment1.m4s', () => {})
    // Captions that do not come are asked for again, by the same session.
    const captions = new Set<string>()
    await page.route('**/text.vtt', (route) => {
      captions.add(route.request().url())
    })
    let fragments = 0
    const generation = Promise.withResolvers<void>()
    await page.route('**/segment0.m4s', async (route) => {
      fragments++
      await generation.promise
      await route.fallback()
    })
    const aborted = dry
      ? page.waitForEvent('requestfailed', (request) =>
          request.url().endsWith('/segment0.m4s'),
        )
      : undefined
    await start.click()
    const video = page.getByLabel('Reprodução de T1E2')
    await expect.poll(() => fragments).toBe(1)
    await page.clock.fastForward(11_000)
    if (dry) {
      // Slow for 45 seconds, it is left for the next file.
      await page.clock.fastForward(35_000)
      await aborted
    }
    generation.resolve()
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(0)
    expect(asked).toEqual(dry ? [0, 1] : [0])
    expect(refused).toBe(dry ? 1 : 0)
    expect(fragments).toBe(1)
    expect(captions.size).toBe(1)
    expect(relayed).toEqual([original])
  })
}

test('a surviving remux takes over from a slow foreground with subtitles and the next segment pending', async ({
  page,
}) => {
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
  await remuxingMotor(page, true)
  const files = ['a', 'b'].map((letter, index) => ({
    next: index + 1,
    fileId: letter.repeat(64),
    resolution: 1080,
    audio: ['ja'],
    url: 'https://example.invalid/' + letter + '.mkv',
  }))
  const asked: number[] = []
  await page.route('https://example.invalid/**', (route) =>
    route.fulfill({ status: 404 }),
  )
  await page.route('**/api/tv/resolver', (route) => {
    const { from, list } = route.request().postDataJSON() as Asked & {
      list?: boolean
    }
    if (!list) asked.push(from)
    return route.fulfill({
      json: {
        ...files[from],
        remux: true,
        originalAudio: ['ja'],
        remaining: 1 - from,
        sources: [1, 2],
        sourceDetails: files,
      },
    })
  })
  await episodePlaylist(page)
  const captions = new Set<string>()
  await page.route('**/text.vtt', (route) => {
    captions.add(new URL(route.request().url()).pathname)
  })
  const generation = Promise.withResolvers<void>()
  const pending = new Set<Request>()
  const settled = (request: Request) => {
    pending.delete(request)
  }
  page.on('requestfinished', settled)
  page.on('requestfailed', settled)
  const sessions: string[] = []
  const closed: string[] = []
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.endsWith('/text.vtt') || path.endsWith('/segment1.m4s'))
      pending.add(request)
    if (request.method() === 'DELETE' && path.startsWith('/hlsv2/'))
      closed.push(path)
  })
  await page.route('**/segment0.m4s', async (route) => {
    const path = new URL(route.request().url()).pathname
    sessions.push(path.slice(0, path.lastIndexOf('/')))
    if (sessions.length === 1) return
    await generation.promise
    await route.fallback()
  })
  let next = 0
  await page.route('**/segment1.m4s', () => {
    next++
  })
  await start.click()
  await expect.poll(() => sessions.length).toBe(1)
  await page.clock.fastForward(4_000)
  await expect.poll(() => sessions.length).toBe(2)
  expect(sessions[1]).not.toBe(sessions[0])
  await expect.poll(() => captions.size).toBe(2)
  const aborted = page.waitForEvent(
    'requestfailed',
    (request) =>
      new URL(request.url()).pathname === sessions[0] + '/segment0.m4s',
  )
  // The slow file is looked past at 45 seconds, and left once the other opens.
  await page.clock.fastForward(42_000)
  generation.resolve()
  await aborted
  await expect.poll(() => next).toBe(1)
  const video = page.locator('[data-player] video')
  await expect(page.locator('video')).toHaveCount(1)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(3)
  const survivor = await video.evaluateHandle((v: HTMLVideoElement) => v)
  const initial = await survivor.evaluate((v) => {
    if (v.paused || v.muted) return null
    return v.currentTime
  })
  expect(initial).not.toBeNull()
  await expect
    .poll(() =>
      survivor.evaluate(
        (v, start) =>
          v.isConnected &&
          !v.paused &&
          !v.muted &&
          v.currentTime >= start + 0.25,
        initial!,
      ),
    )
    .toBe(true)
  // The captions gave up as the clock moved, and are asked for again.
  await expect
    .poll(() =>
      [...pending].map((request) => new URL(request.url()).pathname).sort(),
    )
    .toEqual([sessions[1] + '/segment1.m4s', sessions[1] + '/text.vtt'])
  expect(next).toBe(1)
  expect(asked).toEqual([0, 1])
  expect(sessions).toHaveLength(2)
  await expect.poll(() => closed).toEqual([sessions[0]])
  expect(captions.size).toBe(2)
})
