import type { Locator, Page } from '@playwright/test'
import {
  audioProfile,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
} from '@filmes/engine'
import {
  engineRun,
  expect,
  loginAsBruno,
  reactHydrated,
  snap,
  test,
} from './support'
import { readFileSync } from 'node:fs'
import {
  indexedFile,
  subtitleTrack,
  VIDEO_TRACK,
} from '../../packages/finder/file-lines.fixture.ts'
import { openPlayerPanel } from './playback-support'
import { GOOGLE_PORT } from './servers'
import { pickVersion, subtitleTime } from './playback-steps'

const LATER = 'Atrasar a legenda 0,1 segundo'
const ORIGINAL = 'Voltar ao tempo original'
const SYNC = 'Sincronizar automaticamente'

// Sincronização automática (#2048): Sal e Ferrugem (tt9000105) has a
// Portuguese subtitle matched by the clip's hash and another found by the
// title alone (fake-google.ts); the server serves the second aligned to the
// first.

test.describe.configure({ mode: 'default' })
const dialogue = 'a'.repeat(32)
const speech = Array.from({ length: 40 }, (_, i) => {
  const start = 1000 + i * 5000 + ((i * i) % 11) * 200
  return [start, start + 1000 + (i % 5) * 300]
})

async function motorScene(page: Page, streams: number) {
  await page.addInitScript(() => localStorage.setItem('finder-motor', '1'))
  await page.route(/^http:\/\/127\.0\.0\.1:11471\//, (route) => {
    const url = new URL(route.request().url())
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json:
        url.pathname === '/filmes'
          ? { service: 'filmes-motor', ready: true }
          : { audio: 'en', streams, speech, videoFps: 24000 / 1001 },
    })
  })
}

async function motorDialogue(
  page: Page,
  streams: number,
  embedded = false,
  pending?: Promise<void>,
) {
  await motorScene(page, streams)
  const url = '/api/legendas/' + dialogue + '.vtt'
  await page.route('**' + url, (route) =>
    route.fulfill({
      contentType: 'text/vtt',
      body: 'WEBVTT\n\n00:00:04.000 --> 00:00:05.000\nOlá\n\n00:01:44.000 --> 00:01:45.000\nFim\n',
    }),
  )
  await page.route('**/api/tv/legendas', async (route) => {
    const body = route.request().postDataJSON()
    if (body.alignment) {
      if (embedded) {
        expect(body.alignment).toEqual({
          cues: speech.map((pair) => pair.map((t) => t + 3000)),
          speech,
        })
        return route.continue()
      }
      if (body.alignment.previous) {
        expect(body.alignment.previous).toEqual({ ratio: 1.04, offset: -3160 })
        return route.fulfill({
          json: { alignment: { ratio: 1, offset: -2000 } },
        })
      }
      expect(body.alignment).toEqual({
        subtitle: dialogue,
        speech,
        videoFps: 24000 / 1001,
        subtitleFps: 25,
      })
      await pending
      return route.fulfill({
        json: { alignment: { ratio: 1.04, offset: -3160 } },
      })
    }
    return route.fulfill({
      json: {
        delay: 0,
        subtitles: embedded
          ? []
          : [{ id: dialogue, url, fps: 25, language: 'pt-BR', match: 'hash' }],
      },
    })
  })
  await loginAsBruno(page)
  const { video, body } = await playSal(page)
  expect(body).toMatchObject({ liveSpeech: true })
  return video
}

test('later playback replaces the first correction without a seek', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  await video.evaluate((v: HTMLVideoElement) => {
    Object.defineProperty(v, 'currentTime', { configurable: true, value: 310 })
    v.dispatchEvent(new Event('timeupdate'))
  })
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(2, 3)
})

test('the player renders the corrected line only inside its interval after seeking', async ({
  page,
}) => {
  await page.route('**/api/tv/resolver', async (route) => {
    const response = await route.fetch()
    const source = (await response.json()) as { next: number }
    return route.fulfill({
      response,
      json: {
        ...source,
        sourceDetails: [
          { next: source.next + 1, inline: 'other' },
          { next: source.next, inline: 'selected' },
        ],
      },
    })
  })
  const asked = page.waitForRequest('**/api/tv/legendas')
  const video = await motorDialogue(page, 1)
  expect((await asked).postDataJSON()).toMatchObject({ inline: 'selected' })
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  // Keep the confirmed fit: subsequent scenes supply no new speech sample.
  await page.route(/filmes\/listen\?/, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { audio: 'en', streams: 1, speech: [] },
    }),
  )
  const cue = page.locator('[data-cue]').filter({ hasText: 'Olá' })
  const seek = (seconds: number) =>
    video.evaluate((v: HTMLVideoElement, time) => {
      v.pause()
      v.currentTime = time
    }, seconds)
  await seek(1.5)
  await expect(cue).toBeVisible()
  await seek(2.5)
  await expect(cue).toHaveCount(0)
  await seek(1.5)
  await expect(cue).toHaveText('Olá')
})

test('the listening ends once far parts of the film agree (#5438)', async ({
  page,
}) => {
  const later = speech.map((pair) => pair.map((t) => t + 600_000))
  const video = await motorDialogue(page, 1)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  await page.route(/filmes\/listen\?.*scene=6/, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { audio: 'en', streams: 1, speech: later },
    }),
  )
  await page.route('**/api/tv/legendas', (route) =>
    route.fulfill({ json: { alignment: null, confirmed: true } }),
  )
  const at = (value: number) =>
    video.evaluate(async (v: HTMLVideoElement, value) => {
      Object.defineProperty(v, 'currentTime', { configurable: true, value })
      v.dispatchEvent(new Event('timeupdate'))
      for (let frame = 0; frame < 2; frame++)
        await new Promise((drawn) => requestAnimationFrame(drawn))
    }, value)
  const asked = aligning(page)
  await at(600)
  const answer = await asked
  await answer.finished()
  const part = (spans: number[][]) => [spans[0]![0], spans.at(-1)![1]]
  // What was heard before goes with it, each part by itself.
  expect(answer.request().postDataJSON().alignment).toMatchObject({
    speech: [...speech, ...later],
    heard: [part(speech), part(later)],
    previous: { ratio: 1.04, offset: -3160 },
  })
  let listened = 0
  page.on('request', (request) => {
    if (request.url().includes('/filmes/listen')) listened++
  })
  for (const seconds of [900, 1300, 2600]) await at(seconds)
  expect(listened).toBe(0)
  expect((await showing(video)).start).toBeCloseTo(1, 3)
})

test('seeking into silence keeps the confirmed dialogue correction', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  await page.route(/filmes\/listen\?.*scene=3[0-9]/, (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { audio: 'en', streams: 1, speech: [] },
    }),
  )
  const quiet = page.waitForResponse(/filmes\/listen\?.*scene=3[0-9]/)
  await video.evaluate((v: HTMLVideoElement) => {
    v.currentTime = 31
  })
  await (await quiet).finished()
  expect((await showing(video)).start).toBeCloseTo(1, 3)
})

test('first playback corrects file dialogue in place and keeps one keyboard delay', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  expect(
    await video.evaluate((v: HTMLVideoElement) => [
      v.paused,
      v.textTracks[0]?.cues?.[1]?.startTime,
    ]),
  ).toEqual([false, 105])
  await page
    .getByRole('button', { name: 'Legenda', exact: true })
    .press('Enter')
  const panel = await subtitleTime(page)
  await panel.getByRole('button', { name: LATER }).press('Enter')
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(1.1, 3)
  // Its own time back, and no delay.
  await panel.getByRole('button', { name: ORIGINAL }).press('Enter')
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(4, 3)
  await video.evaluate(async (v: HTMLVideoElement) => {
    const sought = new Promise<void>((resolve) =>
      v.addEventListener('seeked', () => resolve(), { once: true }),
    )
    v.currentTime = 31
    await sought
  })
  const scene = page.waitForRequest(/filmes\/listen\?.*scene=/)
  await panel.getByRole('button', { name: SYNC }).press('Enter')
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  const read = new URL((await scene).url())
  expect(Number(read.searchParams.get('scene'))).toBeGreaterThanOrEqual(31)
  expect(
    await video.evaluate(
      (v: HTMLVideoElement) => !v.paused && v.currentTime >= 31,
    ),
  ).toBe(true)
})

test('a browser without audio selection cannot borrow timing from a dual audio file', async ({
  page,
}) => {
  const heard = page.waitForResponse(/filmes\/listen\?.*scene=/)
  const video = await motorDialogue(page, 2)
  await heard
  await expect.poll(async () => (await showing(video)).start).toBe(4)
  await page
    .getByRole('button', { name: 'Legenda', exact: true })
    .press('Enter')
  const panel = await subtitleTime(page)
  await expect(panel.getByRole('button', { name: ORIGINAL })).toBeVisible()
  await expect(panel.getByRole('button', { name: SYNC })).toHaveCount(0)
})

test('embedded dialogue uses observed intervals and retains the manual off choice', async ({
  page,
}) => {
  const video = await motorDialogue(page, 1, true)
  await video.evaluate((v: HTMLVideoElement, pairs) => {
    const track = v.addTextTrack('subtitles', 'Diálogo', 'pt-BR')
    track.mode = 'showing'
    for (const [start, end] of pairs)
      track.addCue(new VTTCue(start / 1000 + 3, end / 1000 + 3, 'Oi'))
  }, speech)
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 1)
  await page
    .getByRole('button', { name: 'Legenda', exact: true })
    .press('Enter')
  const panel = await subtitleTime(page)
  await panel.getByRole('button', { name: ORIGINAL }).press('Enter')
  await expect.poll(async () => (await showing(video)).start).toBe(4)
  await panel.getByRole('button', { name: 'Voltar ao menu' }).press('Enter')
  await page.getByRole('radio', { name: 'Desligada' }).press('Space')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode))
    .toBe('disabled')
  await video.evaluate((v: HTMLVideoElement) => {
    const late = v.addTextTrack('subtitles', 'Outra versão', 'pt-BR')
    late.addCue(new VTTCue(0, 60, 'Outra fala'))
  })
  await expect
    .poll(() =>
      video.evaluate((v: HTMLVideoElement) =>
        Array.from(v.textTracks, (track) => track.mode),
      ),
    )
    .toEqual(['disabled', 'disabled'])
})

test('turning captions off rejects a pending correction', async ({ page }) => {
  const { promise, resolve } = Promise.withResolvers<void>()
  const asked = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/legendas') &&
      Boolean(request.postDataJSON()?.alignment),
  )
  const video = await motorDialogue(page, 1, false, promise)
  const request = await asked
  await page
    .getByRole('button', { name: 'Legenda', exact: true })
    .press('Enter')
  await page.getByRole('radio', { name: 'Desligada' }).press('Space')
  resolve()
  await (await request.response())?.finished()
  await expect(page.getByRole('radio', { name: 'Desligada' })).toBeChecked()
  await expect(page.getByRole('radio', { name: /sincronizada/ })).toHaveCount(0)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
})

async function playSal(page: Page) {
  await page.goto('/filme/tt9000105')
  // The second test finds the position the first one left.
  const start = page.getByRole('button', {
    name: /^(Assistir filme|Continuar de)/,
  })
  await reactHydrated(start)
  const asked = page.waitForRequest('**/api/tv/legendas')
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0)
  return { video, body: (await asked).postDataJSON() as object }
}

/** Opens Legenda and chooses the subtitle found by the title. */
async function chooseByTitle(page: Page) {
  await openPlayerPanel(page, 'Legenda')
  const panel = page.getByRole('dialog', { name: 'Legenda', exact: true })
  await pickVersion(page, 'Português', /^Português 2/)
  const byTitle = panel.getByRole('radio', { name: /^Português/ })
  await expect(byTitle).toBeChecked()
  return { panel, byTitle }
}

/** The showing track's file and its first cue's start, in s. */
const showing = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => {
    const track = Array.from(v.textTracks).find((t) => t.mode === 'showing')
    const element = track?.id
      ? v.querySelector<HTMLTrackElement>(`#${track.id}`)
      : null
    return {
      src: element?.getAttribute('src'),
      start: track?.cues?.[0]?.startTime,
    }
  })

async function undoAndAgain(page: Page, panel: Locator, video: Locator) {
  const synced = await showing(video)
  const sync = panel.getByRole('button', { name: SYNC })
  await expect(sync).toHaveAccessibleName(/sincronizada$/)
  await panel.getByRole('button', { name: ORIGINAL }).click()
  await expect(sync).toHaveAccessibleName(SYNC)
  await expect.poll(async () => (await showing(video)).src).not.toBe(synced.src)
  const again = page.waitForResponse(
    /\/api\/legendas\/[0-9a-f]{32}\.vtt\?desde=\d+$/,
  )
  await sync.click()
  expect((await again).status()).toBe(200)
  await expect(sync).toHaveAccessibleName(/sincronizada$/)
  await expect
    .poll(async () => (await showing(video)).src)
    .toMatch(new RegExp(`^${synced.src}\\?desde=\\d+$`))
  return synced
}

async function delayOnTop(page: Page, panel: Locator, video: Locator) {
  await expect.poll(async () => (await showing(video)).start).toBeDefined()
  const before = (await showing(video)).start!
  const saved = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/legendas') &&
      request.postDataJSON()?.delay === 100,
  )
  await panel.getByRole('button', { name: LATER }).click()
  await saved
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(before + 0.1, 3)
}

const savedDelay = (page: Page, delay: number) =>
  page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/legendas') &&
      request.postDataJSON()?.delay === delay,
  )

/** G and H (#2642) save to the same delay of the file as the panel, and
 * leave it where they found it. */
async function keysSaved(page: Page, panel: Locator) {
  await panel.getByRole('button', { name: 'Fechar' }).click()
  const later = savedDelay(page, 600)
  await page.keyboard.press('h')
  await later
  await expect(page.getByText('Atraso da legenda: +0,6 s')).toBeVisible()
  const back = savedDelay(page, 100)
  await page.keyboard.press('g')
  await back
  await expect(page.getByText('Atraso da legenda: +0,1 s')).toBeVisible()
}

test('a subtitle found by the title plays aligned, undoes, syncs again and takes the delay on top', async ({
  page,
}, info) => {
  await loginAsBruno(page)
  const { video, body } = await playSal(page)
  expect(body).toMatchObject({ autosync: true })
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  const { panel, byTitle } = await chooseByTitle(page)
  await expect(byTitle).toHaveAccessibleName(/sincronizada$/)
  await snap(page, info, 'subtitle-sync', panel)
  const time = await subtitleTime(page)
  await undoAndAgain(page, time, video)
  await delayOnTop(page, time, video)
  await keysSaved(page, time)
})

test('with the automatic sync off in Reprodução, the subtitle keeps its own timing', async ({
  page,
}) => {
  await engineRun((engine) =>
    engine.run(
      audioProfileSet({
        person: 'bruno',
        profile: { ...DEFAULT_AUDIO_PROFILE, subtitleAutosync: false },
      }),
      { owner: 'bruno' },
    ),
  )
  const saved = await engineRun((engine) =>
    engine.run(audioProfile({ person: 'bruno' }), { owner: 'bruno' }),
  )
  expect(saved.profile.subtitleAutosync).toBe(false)
  // A legacy Motor knows only the combined endpoint, which always decodes audio.
  const readings: string[] = []
  await page.addInitScript(() => localStorage.setItem('finder-motor', '1'))
  await page.route(/^http:\/\/127\.0\.0\.1:11471\//, (route) => {
    const path = new URL(route.request().url()).pathname
    const headers = { 'access-control-allow-origin': '*' }
    if (path === '/filmes')
      return route.fulfill({
        headers,
        json: { service: 'filmes-motor', ready: true },
      })
    if (path === '/filmes/embedded' || path === '/filmes/listen')
      readings.push(path)
    return route.fulfill({ headers, status: 404 })
  })
  await page.route('**/api/tv/legendas', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    await route.fulfill({ response, json: { ...data, local: ['embedded'] } })
  })
  const lookup = page.waitForResponse(/filmes\/embedded\?/)
  await loginAsBruno(page)
  const { body } = await playSal(page)
  expect(body).toMatchObject({ autosync: false })
  await lookup
  const { byTitle } = await chooseByTitle(page)
  await expect(byTitle).not.toHaveAccessibleName(/sincronizada/)
  const time = await subtitleTime(page)
  await expect(time.getByRole('button', { name: SYNC })).toHaveCount(0)
  expect(readings).toEqual(['/filmes/embedded'])
})

// Sync by the audio in the browser (#2641): with no Motor, the page reads the
// speech of dialogue.webm itself (WASM voice detection) and the server aligns
// the one subtitle found for it, by the title, whose lines all show 3 s after
// they are spoken (fake-google.ts). The clip is a recording: 40 lines over
// music, the first spoken at 2 s.

const FIRST_LINE = 'Where did you put the keys?'

type Opened = {
  download?: string
  /** The server's name for the file; none, as `path` is not what it opened. */
  fileLines?: string
  legendas?: (body: { alignment?: object; fileLines?: string }) => {
    json?: object
    send?: object
  }
}

/** Sal e Ferrugem plays `path` from the stand-in server, with the automatic
 * sync on (a test above turns it off); nothing she does here is saved, so no
 * other test finds its position or delay. */
async function playDialogue(
  page: Page,
  path: string,
  { download, fileLines, legendas }: Opened = {},
) {
  await engineRun((engine) =>
    engine.run(
      audioProfileSet({ person: 'bruno', profile: DEFAULT_AUDIO_PROFILE }),
      { owner: 'bruno' },
    ),
  )
  await page.route('**/api/tv/posicao', (route) => {
    const sample = route.request().postDataJSON() as { position?: number }
    return route.fulfill({
      json: { position: sample.position ?? 0, revisions: [] },
    })
  })
  await page.route('**/api/tv/assistida', (route) =>
    route.fulfill({ json: {} }),
  )
  await page.route('**/api/tv/legendas', (route) => {
    const body = route.request().postDataJSON()
    if (typeof body?.delay === 'number') return route.fulfill({ json: {} })
    const { json, send } = legendas?.(body) ?? {}
    return json ? route.fulfill({ json }) : route.fallback({ postData: send })
  })
  await page.route('**/api/tv/resolver', async (route) => {
    const original = (await (await route.fetch()).json()) as object
    await route.fulfill({
      json: {
        ...original,
        url: `http://localhost:${GOOGLE_PORT}/${path}`,
        remux: false,
        sourceDetails: undefined,
        fileLines,
        // The replacement clip has English dialogue, unlike the fixture film.
        originalAudio: ['en'],
        audio: ['en'],
        ...(download && { download }),
      },
    })
  })
  await loginAsBruno(page)
  return (await playSal(page)).video
}

/** When the showing subtitle's line with `text` starts, in s. */
const lineStart = (video: Locator, text: string) =>
  video.evaluate((v: HTMLVideoElement, text) => {
    const track = Array.from(v.textTracks).find((t) => t.mode === 'showing')
    const cue = Array.from(track?.cues ?? []).find(
      (c) => (c as VTTCue).text === text,
    )
    return cue?.startTime
  }, text)

/** Opens Legenda, paused, with the Portuguese subtitle chosen:
 * an earlier test may have left this film with none. */
async function choosePortuguese(page: Page, video: Locator) {
  await video.evaluate((v: HTMLVideoElement) => v.pause())
  await openPlayerPanel(page, 'Legenda')
  const panel = page.getByRole('dialog', { name: 'Legenda', exact: true })
  const portuguese = panel.getByRole('radio', { name: /^Português/ })
  await portuguese.click()
  await expect(portuguese).toBeChecked()
  return panel
}

const aligning = (page: Page) =>
  page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tv/legendas') &&
      Boolean(response.request().postDataJSON()?.alignment),
  )

test('with no Motor, the browser syncs a subtitle found by the title to the audio', async ({
  page,
}, info) => {
  const aligned = aligning(page)
  const video = await playDialogue(page, 'dialogue.webm')
  const panel = await choosePortuguese(page, video)
  const response = await aligned
  const sent = response.request().postDataJSON().alignment as {
    speech: number[][]
  }
  expect(sent.speech.length).toBeGreaterThanOrEqual(20)
  const { alignment } = (await response.json()) as {
    alignment: { ratio: number; offset: number }
  }
  expect(alignment.ratio).toBe(1)
  expect(Math.abs(alignment.offset + 3000)).toBeLessThan(200)
  await expect
    .poll(async () => Math.abs(((await lineStart(video, FIRST_LINE)) ?? 9) - 2))
    .toBeLessThan(0.2)
  await expect(
    panel.getByRole('radio', { name: /sincronizada$/ }),
  ).toBeChecked()
  await snap(page, info, 'subtitle-speech-sync', panel)
  const time = await subtitleTime(page)
  // The delay goes on top of the fit.
  const synced = (await lineStart(video, FIRST_LINE))!
  await time.getByRole('button', { name: LATER }).click()
  await expect
    .poll(async () => (await lineStart(video, FIRST_LINE))! - synced)
    .toBeCloseTo(0.1, 3)
  // Sincronizar automaticamente reads the audio again from where it is.
  const again = aligning(page)
  await time.getByRole('button', { name: SYNC }).click()
  const fresh = (await (await again).json()) as { alignment: typeof alignment }
  expect(Math.abs(fresh.alignment.offset + 3000)).toBeLessThan(200)
  await expect(time.getByRole('button', { name: SYNC })).toHaveAccessibleName(
    /sincronizada$/,
  )
  // Another stretch of speech may move the fit by a few ms.
  await expect
    .poll(async () => (await lineStart(video, FIRST_LINE))! - synced)
    .toBeCloseTo(0.1, 1)
})

/** When each line of dialogue.srt is spoken, in ms: 3 s before it shows. */
const spokenAt = () =>
  [
    ...readFileSync(
      new URL('./dialogue.srt', import.meta.url),
      'utf8',
    ).matchAll(/(\d+):(\d+):(\d+),(\d+) -->/g),
  ].map(
    ([, h, m, s, ms]) =>
      ((Number(h) * 60 + Number(m)) * 60 + Number(s)) * 1000 +
      Number(ms) -
      3000,
  )

/** The page's own reads of the clip find, after the ones of its hash, a file
 * with a subtitle track that starts with the speech. Tells the ranges read. */
async function withOwnLines(page: Page) {
  const file = Buffer.from(
    indexedFile({
      tracks: [VIDEO_TRACK, subtitleTrack(2)],
      entries: { 2: spokenAt() },
      minutes: 2,
      film: 400_000,
    }),
  )
  // The server keeps a confirmed time for a file it can name (#5463), and the
  // other tests play this clip too.
  await page.route('**/api/tv/legendas', (route) => {
    const { hash, size, ...body } = route.request().postDataJSON() as {
      hash?: string
      size?: number
      alignment?: object
    }
    return body.alignment && hash && size
      ? route.fallback({ postData: body })
      : route.fallback()
  })
  const read: string[] = []
  let heads = 0
  // Each opening reads its hash first.
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame())
      heads = 0
  })
  await page.route('**/dialogue.webm', (route) => {
    const request = route.request()
    const range = request.headers().range ?? ''
    if (range === 'bytes=0-65535') heads++
    // The player's own readers ask to the end of the file.
    const [, from, to] = /(\d+)-(\d+)/.exec(range) ?? []
    if (!to || request.resourceType() !== 'fetch' || heads < 2)
      return route.fallback()
    read.push(range)
    const body = file.subarray(Number(from), Number(to) + 1)
    return route.fulfill({
      status: 206,
      headers: {
        'access-control-allow-origin': '*',
        'content-range': `bytes ${from}-${Number(from) + body.length - 1}/${file.length}`,
      },
      body,
    })
  })
  return read
}

test("the file's own lines time a subtitle found by the title, with no audio read (#5464)", async ({
  page,
}) => {
  const read = await withOwnLines(page)
  const aligned = aligning(page)
  const video = await playDialogue(page, 'dialogue.webm')
  await choosePortuguese(page, video)
  const response = await aligned
  const sent = response.request().postDataJSON().alignment as object
  expect(Object.keys(sent).toSorted()).toEqual(['reference', 'subtitle'])
  const { answer } = (await response.json()) as { answer: string }
  expect(answer).toBe('fitted')
  const off = async () =>
    Math.abs(((await lineStart(video, FIRST_LINE)) ?? 9) - 2)
  await expect.poll(off).toBeLessThan(0.2)
  const time = await subtitleTime(page)
  const sync = time.getByRole('button', { name: SYNC })
  await expect(sync).toHaveAccessibleName(/sincronizada$/)
  await time.getByRole('button', { name: LATER }).click()
  await expect.poll(off).toBeCloseTo(0.1, 1)
  // Its own time back, and by the file's lines again when she asks.
  await time.getByRole('button', { name: ORIGINAL }).click()
  await expect.poll(off).toBeCloseTo(3, 1)
  const reads = read.length
  const again = aligning(page)
  await sync.click()
  expect((await again).request().postDataJSON().alignment).toHaveProperty(
    'reference',
  )
  await expect.poll(off).toBeLessThan(0.2)
  // The index is read once, and nothing listens after it answered.
  expect(read.length).toBe(reads)
  expect(reads).toBeLessThanOrEqual(3)
})

test('opened again, the film has the subtitle as she put it back, until she asks for its time (#5828)', async ({
  page,
}) => {
  await withOwnLines(page)
  const asked: object[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/tv/legendas')) return
    const { alignment } = request.postDataJSON() as { alignment?: object }
    if (alignment) asked.push(alignment)
  })
  const video = await playDialogue(page, 'dialogue.webm')
  await choosePortuguese(page, video)
  const off = async () =>
    Math.abs(((await lineStart(video, FIRST_LINE)) ?? 9) - 2)
  await expect.poll(off).toBeLessThan(0.2)
  const undo = await subtitleTime(page)
  await undo.getByRole('button', { name: ORIGINAL }).click()
  await expect.poll(off).toBeCloseTo(3, 1)
  asked.length = 0
  await playSal(page)
  await choosePortuguese(page, video)
  await expect.poll(off).toBeCloseTo(3, 1)
  // The first time it was asked for and moved within this.
  await page.waitForTimeout(5000)
  expect(await off()).toBeCloseTo(3, 1)
  expect(asked).toEqual([])
  const time = await subtitleTime(page)
  await time.getByRole('button', { name: SYNC }).click()
  await expect.poll(off).toBeLessThan(0.2)
  await playSal(page)
  await choosePortuguese(page, video)
  await expect.poll(off).toBeLessThan(0.2)
})

test('a server that does not know the question leaves the subtitle to the audio', async ({
  page,
}) => {
  await withOwnLines(page)
  const asked: string[] = []
  await page.route('**/api/tv/legendas', (route) => {
    const { alignment } = route.request().postDataJSON() as {
      alignment?: object
    }
    if (!alignment) return route.fallback()
    asked.push('reference' in alignment ? 'reference' : 'speech')
    return 'reference' in alignment
      ? route.fulfill({ status: 400, json: {} })
      : route.fulfill({ json: { alignment: { ratio: 1, offset: -3000 } } })
  })
  // The audio is the clip's own.
  await page.route('**/dialogue.webm', (route) =>
    asked.length ? route.continue() : route.fallback(),
  )
  const heard = page.waitForRequest(
    (request) =>
      request.url().endsWith('/api/tv/legendas') &&
      Boolean(request.postDataJSON()?.alignment?.speech),
  )
  const video = await playDialogue(page, 'dialogue.webm')
  const panel = await choosePortuguese(page, video)
  await heard
  await expect(
    panel.getByRole('radio', { name: /sincronizada$/ }),
  ).toBeVisible()
  expect(asked).toEqual(['reference', 'speech'])
})

// Another subtitle of the language (#5462), for one with no time after two
// minutes of film: the first of the two found by the title fits nothing.
const FITS_NOTHING = 'a'.repeat(32)
const FITS = 'b'.repeat(32)

async function withTwoSubtitles(
  page: Page,
  answer: object,
  fileLines?: string,
) {
  const read = await withOwnLines(page)
  const asked: { others: string[]; references?: object[] }[] = []
  const lines = (start: number) =>
    `WEBVTT\n\n00:00:0${start}.000 --> 00:00:0${start + 1}.000\n${FIRST_LINE}\n\n00:03:20.000 --> 00:03:21.000\nFim\n`
  for (const [id, start] of [
    [FITS_NOTHING, 8],
    [FITS, 5],
  ] as const)
    await page.route(`**/api/legendas/${id}.vtt`, (route) =>
      route.fulfill({ contentType: 'text/vtt', body: lines(start) }),
    )
  await page.route('**/api/tv/legendas', (route) => {
    const { alignment } = route.request().postDataJSON() as {
      alignment?: { others?: string[] }
    }
    if (!alignment)
      return route.fulfill({
        json: {
          subtitles: [FITS_NOTHING, FITS].map((id) => ({
            id,
            url: `/api/legendas/${id}.vtt`,
            language: 'pt-BR',
            match: 'imdb',
          })),
        },
      })
    if (!('others' in alignment))
      return route.fulfill({
        json: { answer: 'unsure', alignment: null, why: 'no clear fit' },
      })
    asked.push(alignment as (typeof asked)[number])
    return route.fulfill({ json: answer })
  })
  const compared = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/tv/legendas') &&
      Boolean(
        response.request().postDataJSON()?.alignment?.[
          fileLines ? 'fileLines' : 'reference'
        ],
      ),
  )
  const video = await playDialogue(page, 'dialogue.webm', { fileLines })
  return { asked, read, video, compared }
}

/** The film's clock goes on for so long, a few seconds at a time. */
const goesOn = (video: Locator, from: number, to: number) =>
  video.evaluate(
    async (v: HTMLVideoElement, [from, to]) => {
      for (let value = from!; value <= to!; value += 4) {
        Object.defineProperty(v, 'currentTime', { configurable: true, value })
        v.dispatchEvent(new Event('timeupdate'))
        await new Promise((drawn) => requestAnimationFrame(drawn))
      }
    },
    [from, to],
  )

test('a subtitle with no time after two minutes gives its place to another, which she can undo (#5462)', async ({
  page,
}, info) => {
  const { asked, video, compared } = await withTwoSubtitles(page, {
    answer: 'another',
    subtitle: FITS,
    url: `/api/legendas/${'d'.repeat(32)}.vtt`,
    alignment: { ratio: 1, offset: -3000 },
    sure: true,
  })
  await compared
  const src = async () => (await showing(video)).src
  await expect.poll(src).toContain(FITS_NOTHING)
  await goesOn(video, 10, 120)
  expect(asked).toHaveLength(0)
  await goesOn(video, 124, 140)
  // In its time from the first line it shows.
  await expect
    .poll(() => showing(video))
    .toEqual({
      src: `/api/legendas/${FITS}.vtt`,
      start: 2,
    })
  expect(asked).toHaveLength(1)
  expect(asked[0]).toMatchObject({ subtitle: FITS_NOTHING, others: [FITS] })
  expect(asked[0]!.references).toHaveLength(1)
  const notice = page.getByText(
    'A legenda estava fora de tempo e foi trocada por outra. Para voltar, abra Legenda.',
  )
  await expect(notice).toBeVisible()
  await snap(page, info, 'subtitle-replaced', video.locator('..'))
  await openPlayerPanel(page, 'Legenda')
  const time = await subtitleTime(page)
  await snap(page, info, 'subtitle-replaced-back', time)
  await time.getByRole('button', { name: 'Voltar à legenda anterior' }).click()
  await expect.poll(src).toContain(FITS_NOTHING)
  await expect(
    time.getByRole('button', { name: 'Voltar à legenda anterior' }),
  ).toHaveCount(0)
  // Brought back by her, it stays.
  await goesOn(video, 144, 420)
  expect(await src()).toContain(FITS_NOTHING)
})

test('a subtitle she picked is not changed: it is told once that the time is hers to set (#5462)', async ({
  page,
}, info) => {
  const { asked, video, compared } = await withTwoSubtitles(page, {
    answer: 'none',
  })
  const panel = await choosePortuguese(page, video)
  await compared
  await pickVersion(page, 'Português', /^Português 2/)
  await panel.getByRole('button', { name: 'Fechar' }).click()
  await goesOn(video, 10, 140)
  const notice = page.getByText(
    'Ainda não deu para acertar o tempo da legenda. Você pode ajustar em Legenda.',
  )
  await expect(notice).toBeVisible()
  await snap(page, info, 'subtitle-off-time', video.locator('..'))
  expect(asked[0]).toMatchObject({ subtitle: FITS, others: [] })
  await expect(notice).toHaveCount(0, { timeout: 12_000 })
  await goesOn(video, 144, 420)
  await expect(notice).toHaveCount(0)
  expect((await showing(video)).src).toContain(FITS)
})

test('on mobile data another subtitle is found by the file the server read, and the page reads nothing (#5462)', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'connection', {
      value: Object.assign(new EventTarget(), { type: 'cellular' }),
    }),
  )
  const fileLines = 'e'.repeat(32)
  const { asked, read, video, compared } = await withTwoSubtitles(
    page,
    {
      answer: 'another',
      subtitle: FITS,
      url: `/api/legendas/${'d'.repeat(32)}.vtt`,
      alignment: { ratio: 1, offset: -3000 },
      sure: true,
    },
    fileLines,
  )
  await compared
  await goesOn(video, 10, 140)
  await expect.poll(async () => (await showing(video)).src).toContain(FITS)
  expect(asked).toEqual([{ subtitle: FITS_NOTHING, others: [FITS], fileLines }])
  expect(read).toEqual([])
})

test('on mobile data nothing is read for the subtitle until she asks', async ({
  page,
}, info) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'connection', {
      value: Object.assign(new EventTarget(), { type: 'cellular' }),
    }),
  )
  const read = await withOwnLines(page)
  const video = await playDialogue(page, 'dialogue.webm')
  await choosePortuguese(page, video)
  const time = await subtitleTime(page)
  await expect(time.getByText(/^Para poupar seus dados móveis/)).toBeVisible()
  expect(read).toEqual([])
  await snap(page, info, 'subtitle-metered', time)
  const aligned = aligning(page)
  await time.getByRole('button', { name: SYNC }).click()
  await aligned
  await expect
    .poll(async () => Math.abs(((await lineStart(video, FIRST_LINE)) ?? 9) - 2))
    .toBeLessThan(0.2)
})

for (const [name, connection] of [
  ['on Wi-Fi', { type: 'wifi' }],
  ['on a phone that does not say its network', undefined],
] as const)
  test(`${name} the subtitle is timed by itself`, async ({ page }) => {
    await page.addInitScript((connection) => {
      Object.defineProperty(navigator, 'connection', {
        value: connection && Object.assign(new EventTarget(), connection),
      })
      Object.defineProperty(screen, 'width', { value: 390 })
      Object.defineProperty(screen, 'height', { value: 844 })
      const match = window.matchMedia.bind(window)
      window.matchMedia = (query) =>
        match(query === '(pointer: coarse)' ? 'all' : query)
    }, connection)
    const read = await withOwnLines(page)
    const video = await playDialogue(page, 'dialogue.webm')
    await choosePortuguese(page, video)
    await expect
      .poll(async () =>
        Math.abs(((await lineStart(video, FIRST_LINE)) ?? 9) - 2),
      )
      .toBeLessThan(0.2)
    expect(read.length).toBeGreaterThan(0)
  })

test('a Real-Debrid link, which no page may read, is synced by the sound of its converted version (#2936)', async ({
  page,
}) => {
  await page.route('**/api/tv/conversao', (route) =>
    route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/converted/{audio}/{subtitles}/{audioCodec}/{quality}.{format}`,
        duration: 95,
        audio: [{ track: 'dia1', language: 'eng', codec: 'aac', channels: 1 }],
      },
    }),
  )
  // The page cannot hash the file, so the search names it here: the stand-in
  // gives the lines of the dialogue only for it (found by the title still).
  await page.route('**/api/tv/legendas', (route) => {
    const body = route.request().postDataJSON() as object
    return 'alignment' in body
      ? route.fallback()
      : route.fallback({
          postData: { ...body, hash: '346472a16389c79f', size: 228_312 },
        })
  })
  const aligned = aligning(page)
  const video = await playDialogue(page, 'no-cors/dialogue.webm', {
    download: 'E2EDIALOGUE1',
  })
  const panel = await choosePortuguese(page, video)
  const { alignment } = (await (await aligned).json()) as {
    alignment: { ratio: number; offset: number } | null
  }
  expect(alignment?.ratio).toBe(1)
  expect(Math.abs(alignment!.offset + 3000)).toBeLessThan(200)
  await expect(
    panel.getByRole('radio', { name: /sincronizada$/ }),
  ).toBeVisible()
})

/** The page can play the clip but not read it, and the server has a name for
 * it. Tells the questions of the time, and how often the page asked for the
 * start of the file: once for its hash, and again for its index. */
async function openedByServer(page: Page, answers: object[]) {
  const fileLines = 'e'.repeat(32)
  const asked: object[] = []
  const listed: unknown[] = []
  const heads: string[] = []
  page.on('request', (request) => {
    const { range } = request.headers()
    if (range === 'bytes=0-65535') heads.push(range)
  })
  const video = await playDialogue(page, 'no-cors/dialogue.webm', {
    fileLines,
    legendas: (body) => {
      if (body.alignment) {
        asked.push(body.alignment)
        return { json: answers[Math.min(asked.length, answers.length) - 1] }
      }
      listed.push(body.fileLines)
      // The stand-in gives the lines of the dialogue only for this file.
      return {
        send: { ...body, hash: '346472a16389c79f', size: 228_312 },
      }
    },
  })
  return { video, asked, listed, heads, fileLines }
}

const FITTED = {
  answer: 'fitted',
  url: `/api/legendas/${'b'.repeat(32)}.vtt`,
  alignment: { ratio: 1, offset: -3000 },
}

test('a file the page cannot read is read by the server, asked again when it did not answer (#5487)', async ({
  page,
}) => {
  const { video, asked, listed, heads, fileLines } = await openedByServer(
    page,
    [{ answer: 'unsure', why: 'unread' }, FITTED],
  )
  expect(listed[0]).toBe(fileLines)
  await choosePortuguese(page, video)
  const off = async () =>
    Math.abs(((await lineStart(video, FIRST_LINE)) ?? 9) - 2)
  await expect.poll(off, { timeout: 15_000 }).toBeLessThan(0.05)
  const question = { subtitle: expect.any(String), fileLines }
  expect(asked).toEqual([question, question])
  const time = await subtitleTime(page)
  const sync = time.getByRole('button', { name: SYNC })
  await expect(sync).toHaveAccessibleName(/sincronizada$/)
  await time.getByRole('button', { name: LATER }).click()
  await expect.poll(off).toBeCloseTo(0.1, 2)
  await time.getByRole('button', { name: ORIGINAL }).click()
  await expect.poll(off).toBeCloseTo(3, 2)
  await sync.click()
  await expect.poll(off).toBeLessThan(0.05)
  expect(heads.length).toBeGreaterThan(1)
  // Nothing listened to the sound, and she asked again from a moment.
  expect(asked).toEqual([
    question,
    question,
    { ...question, from: expect.any(Number) },
  ])
})

test('Sincronizar automaticamente tries a kept time again, which stays until there is a better one (#5457)', async ({
  page,
}) => {
  const read = await withOwnLines(page)
  const asked: { from?: number }[] = []
  const kept = FITS
  await page.route(`**/api/legendas/${kept}.vtt*`, (route) =>
    route.fulfill({
      contentType: 'text/vtt',
      body: `WEBVTT\n\n00:00:04.000 --> 00:00:05.000\n${FIRST_LINE}\n\n00:03:20.000 --> 00:03:21.000\nFim\n`,
    }),
  )
  let answer: (() => void) | undefined
  const answered = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/api/tv/legendas', async (route) => {
    const { alignment } = route.request().postDataJSON() as {
      alignment?: { from?: number }
    }
    if (alignment) {
      asked.push(alignment)
      await answered
      return route.fulfill({
        json: { answer: 'fitted', alignment: { ratio: 1, offset: -2000 } },
      })
    }
    return route.fulfill({
      json: {
        subtitles: [
          {
            id: kept,
            url: `/api/legendas/${kept}.vtt`,
            raw: `/api/legendas/${FITS_NOTHING}.vtt`,
            language: 'pt-BR',
            match: 'imdb',
            kept: true,
            synced: true,
          },
        ],
      },
    })
  })
  const video = await playDialogue(page, 'dialogue.webm')
  await choosePortuguese(page, video)
  const at = () => lineStart(video, FIRST_LINE)
  await expect.poll(at).toBe(4)
  const time = await subtitleTime(page)
  const sync = time.getByRole('button', { name: SYNC })
  await expect(sync).toHaveAccessibleName(/sincronizada$/)
  // It is settled: nothing compares it.
  expect(asked).toHaveLength(0)
  expect(read).toHaveLength(0)
  await sync.click()
  await expect.poll(() => asked.length).toBe(1)
  expect(asked[0]!.from).toBe(
    Math.round(
      (await video.evaluate((v: HTMLVideoElement) => v.currentTime)) * 1000,
    ),
  )
  await expect(time.getByText('Sincronizando a legenda…')).toBeVisible()
  expect(await at()).toBe(4)
  answer!()
  await expect.poll(at).toBe(2)
  await expect(sync).toHaveAccessibleName(/sincronizada$/)
})

test('on mobile data the server reads the file, and the page nothing (#5487)', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'connection', {
      value: Object.assign(new EventTarget(), { type: 'cellular' }),
    }),
  )
  const { video, asked, heads } = await openedByServer(page, [
    { answer: 'unsure', why: 'no subtitles' },
  ])
  await choosePortuguese(page, video)
  const time = await subtitleTime(page)
  await expect(time.getByText(/^Para poupar seus dados móveis/)).toBeVisible()
  expect(asked).toHaveLength(1)
  expect(heads).toHaveLength(1)
})

test('the browser hears the dialogue of a 5.1 track on its centre channel', async ({
  page,
}) => {
  const aligned = aligning(page)
  const video = await playDialogue(page, 'dialogue-surround.mkv')
  const panel = await choosePortuguese(page, video)
  const { alignment } = (await (await aligned).json()) as {
    alignment: { ratio: number; offset: number } | null
  }
  expect(alignment?.ratio).toBe(1)
  expect(Math.abs(alignment!.offset + 3000)).toBeLessThan(200)
  await expect(
    panel.getByRole('radio', { name: /sincronizada$/ }),
  ).toBeVisible()
})

test('audio that fits nothing is read again only past what was read, and later each time', async ({
  page,
}) => {
  let requests = 0
  await page.route('**/api/tv/legendas', async (route) => {
    if (!route.request().postDataJSON()?.alignment) return route.fallback()
    return route.fulfill({ json: { alignment: null } })
  })
  const unfit = aligning(page)
  const video = await playDialogue(page, 'dialogue.webm')
  await choosePortuguese(page, video)
  await unfit
  const panel = await subtitleTime(page)
  const reading = panel.getByText('Sincronizando a legenda pelo áudio…')
  await expect(reading).toHaveCount(0)
  page.on('request', (request) => {
    if (request.url().endsWith('/dialogue.webm')) requests++
  })
  // The film's clock goes on; the clip's end stands for a scene with no lines.
  for (const [seconds, read] of [
    [100, false],
    [125, true],
    [200, false],
    [300, false],
    [370, true],
    [800, false],
    [860, true],
  ] as const) {
    const before = requests
    await video.evaluate(async (v: HTMLVideoElement, value) => {
      Object.defineProperty(v, 'currentTime', { configurable: true, value })
      v.dispatchEvent(new Event('timeupdate'))
      // The player says it reads as soon as it starts.
      for (let frame = 0; frame < 2; frame++)
        await new Promise((drawn) => requestAnimationFrame(drawn))
    }, seconds)
    if (read)
      await expect
        .poll(() => requests, `at ${seconds} s`)
        .toBeGreaterThan(before)
    await expect(reading).toHaveCount(0)
    if (!read) expect(requests, `at ${seconds} s`).toBe(before)
  }
})

test('audio this page cannot read leaves the subtitle to the delay, and says so', async ({
  page,
}, info) => {
  let asked = false
  page.on('request', (request) => {
    if (
      request.url().endsWith('/api/tv/legendas') &&
      request.postDataJSON()?.alignment
    )
      asked = true
  })
  const video = await playDialogue(page, 'no-cors/dialogue.webm')
  await choosePortuguese(page, video)
  const panel = await subtitleTime(page)
  await expect(
    panel.getByText(
      'Não deu para ler o áudio deste arquivo. Acerte a legenda com − e +.',
    ),
  ).toBeVisible()
  await snap(page, info, 'subtitle-audio-unreadable', panel)
  const before = (await showing(video)).start!
  await panel.getByRole('button', { name: LATER }).click()
  await expect
    .poll(async () => (await showing(video)).start)
    .toBeCloseTo(before + 0.1, 3)
  expect(asked).toBe(false)
})

// While a subtitle shows, G and H move the delay 0,5 s and save it for the
// file (#2642); its buttons are only in Legenda (#3183).
test('G and H move the subtitle half a second, and its buttons are only in Legenda', async ({
  page,
}, info) => {
  const video = await playDialogue(page, 'no-cors/dialogue.webm')
  const panel = await choosePortuguese(page, video)
  await panel.getByRole('button', { name: 'Fechar' }).click()
  const start = async () => (await showing(video)).start
  const before = (await start())!
  await expect(page.getByRole('button', { name: 'Legenda' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^(Adiantar|Atrasar) a legenda/ }),
  ).toHaveCount(0)
  await page.keyboard.press('h')
  await expect.poll(start).toBeCloseTo(before + 0.5, 3)
  await expect(page.getByText(/^Atraso da legenda: /)).toBeVisible()
  await snap(page, info, 'subtitle-keys', video.locator('..'))
  await page.keyboard.press('g')
  await expect.poll(start).toBeCloseTo(before, 3)
})

test('says that the subtitle that is on is still loading, over a film that goes on', async ({
  page,
}, info) => {
  const video = await motorDialogue(page, 1)
  const player = page.locator('[data-switch-notice]').locator('..')
  await expect.poll(async () => (await showing(video)).start).toBeCloseTo(1, 3)
  await snap(page, info, 'subtitle-late-before', player)
  await video.evaluate((v: HTMLVideoElement) =>
    v.dispatchEvent(new CustomEvent('subtitle-late', { detail: 'http_504' })),
  )
  await expect(page.locator('[data-switch-notice]')).toHaveText(
    'A legenda ainda está carregando',
  )
  await snap(page, info, 'subtitle-late-after', player)
  expect(await video.evaluate((v: HTMLVideoElement) => v.paused)).toBe(false)
})
