import type { Locator, Page } from '@playwright/test'
import { GOOGLE_PORT } from './servers'
import { BOX_PER_SECOND, BOX_SECONDS, LEFT, RIGHT } from './hdr-clip'
import { shownSubtitle, openPlayerPanel } from './playback-support'
import { expect, reactHydrated } from './support'

// A film whose file has tracks the page reads itself, and what the speaker
// gets of it (`embedded-audio.e2e.ts`, `drawn-picture.e2e.ts`,
// `extension.e2e.ts`).

export const ENGLISH = 440
export const GERMAN = 880
export const COMMENTARY = 1320

/** She stopped at `position`, in ms, and nothing she does here is saved. */
export async function saveNothing(page: Page, position: number) {
  await page.route('**/api/tv/posicao', (route) => {
    const sample = route.request().postDataJSON() as { position?: number }
    return route.fulfill({
      json: { position: sample.position ?? position, revisions: [] },
    })
  })
  await page.route('**/api/tv/assistida', (route) =>
    route.fulfill({ json: {} }),
  )
}

const clipUrl = (file: string) =>
  new URL(file, `http://localhost:${GOOGLE_PORT}/`).href

/** Each episode, by its id, plays its file, which the page may read. With
 * `release`, the IntroDB markers are of a file that lasts that many seconds:
 * the player ignores those of any other length. */
export async function serveEpisodes(
  page: Page,
  files: Record<string, string>,
  release?: number,
) {
  await saveNothing(page, 0)
  await page.route('**/api/tv/resolver', async (route) => {
    const { episodeId } = route.request().postDataJSON() as {
      episodeId: string
    }
    const original = (await (await route.fetch()).json()) as {
      markers?: Record<string, { source?: string; duration?: number }>
    }
    if (release)
      for (const marker of Object.values(original.markers ?? {}))
        if (marker.source === 'introdb') marker.duration = release
    const file = files[episodeId]!
    await route.fulfill({
      json: {
        ...original,
        url: clipUrl(file),
        remux: file.endsWith('.mkv'),
        sourceDetails: undefined,
      },
    })
  })
}

/** The film plays `file` from the stand-in server; nothing she does here is
 * saved, so the phone and the desktop runs share no position. */
export async function playFile(
  page: Page,
  file: string,
  {
    language,
    position = 0,
    remux = false,
    converted,
    selfSufficient = false,
    startsWithin,
    styledSubtitles,
    next = file,
    starts = true,
    asks = false,
    unread = false,
    proxied = false,
  }: {
    /** The profile's audio: what the title's original is, here. */
    language?: string
    position?: number
    /** The server says a browser may not open it (#2764). */
    remux?: boolean
    /** A Real-Debrid link with a converted version, and the languages the
     * addons name (#2879), the first track's first. */
    converted?: string[]
    /** The server knows that `file` plays by itself here (#3315); not what
     * follows it. */
    selfSufficient?: boolean
    /** How long the picture may take, in ms, when the page converts it to
     * H.264: the CI has no graphics card, so its processor decodes and
     * encodes a whole stretch before the first frame (#3142). */
    startsWithin?: number
    /** An ASS subtitle in Portuguese, by its text. */
    styledSubtitles?: string
    /** What the resolver gives once `file` failed. */
    next?: string
    /** Whether to wait until the film goes on. */
    starts?: boolean
    /** Another language than hers would play: she says it may (#3319). */
    asks?: boolean
    /** The server has nothing of the converted version. */
    unread?: boolean
    /** The page may read the file through the Finder (#3619). */
    proxied?: boolean
  } = {},
) {
  await saveNothing(page, position)
  let given = file
  let alone = selfSufficient
  await page.route('**/api/tv/resolver', async (route) => {
    const url = clipUrl(given)
    const known = alone && { selfSufficient: true, remux: undefined }
    given = next
    alone = false
    const original = (await (await route.fetch()).json()) as object
    await route.fulfill({
      json: {
        ...original,
        url,
        remux,
        originalAudio: language && [language],
        sourceDetails: undefined,
        ...(styledSubtitles && {
          styledSubtitles: [{ language: 'pt', url: '/film.ass' }],
        }),
        ...(proxied && { proxy: '/api/video/e2e' }),
        ...(converted && { download: 'E2EDOWNLOAD1', audio: converted }),
        ...known,
      },
    })
  })
  await page.route('**/api/video/e2e', async (route) => {
    const clip = clipUrl(file.replace('no-cors/', ''))
    await route.fulfill({ response: await route.fetch({ url: clip }) })
  })
  await page.route('**/film.ass', (route) =>
    route.fulfill({ contentType: 'text/plain', body: styledSubtitles }),
  )
  await page.route('**/api/tv/conversao', (route) =>
    route.fulfill({
      status: unread ? 502 : 200,
      json: {
        url: `http://localhost:${GOOGLE_PORT}/converted/{audio}/{subtitles}/{audioCodec}/{quality}.{format}`,
        duration: 40,
        video: 'h264',
        audio: (converted?.[0] === 'de' ? ['ger', 'eng'] : ['eng', 'ger']).map(
          (language) => ({
            track: language + '1',
            language,
            codec: 'aac',
            channels: 1,
          }),
        ),
      },
    }),
  )
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await video.waitFor({ state: 'visible' })
  if (!starts) return video
  if (asks)
    await page.getByRole('button', { name: 'Assistir em outro idioma' }).click()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
      timeout: startsWithin,
    })
    .toBeGreaterThan(0)
  return video
}

/** Paused at `time`, with the subtitle the profile shows (Portuguese) or
 * with none, turned off by hand. */
export async function pauseAt(video: Locator, time: number, subtitle: boolean) {
  await video.evaluate((v: HTMLVideoElement, time) => {
    v.pause()
    v.currentTime = time
    v.dataset.original = 'yes'
    v.addTextTrack('subtitles', 'English', 'en')
    v.addTextTrack('subtitles', 'Português', 'pt-BR')
  }, time)
  await expect.poll(() => shownSubtitle(video)).toBe('pt-BR')
  if (subtitle) return
  await video.evaluate((v: HTMLVideoElement) => {
    for (const track of Array.from(v.textTracks)) track.mode = 'disabled'
  })
  await expect.poll(() => shownSubtitle(video)).toBe(undefined)
}

export async function audioGroup(page: Page) {
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  if (!(await panel.isVisible())) await openPlayerPanel(page, 'Voz')
  return panel.getByRole('group', { name: 'Voz', exact: true })
}

/** Listens to the element from here on: an analyser behind it, its louder
 * frequency read on demand (`window.tone()`). */
export async function listen(video: Locator) {
  await video.evaluate((v: HTMLVideoElement) => {
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 8192
    // Sparse reads would otherwise keep the previous track loud after a switch.
    analyser.smoothingTimeConstant = 0
    context.createMediaElementSource(v).connect(analyser)
    analyser.connect(context.destination)
    void context.resume()
    const bins = new Float32Array(analyser.frequencyBinCount)
    Object.assign(window, {
      tone() {
        analyser.getFloatFrequencyData(bins)
        let loudest = 0
        for (let index = 1; index < bins.length; index++)
          if (bins[index]! > bins[loudest]!) loudest = index
        if (bins[loudest]! < -90) return 0
        return Math.round((loudest * context.sampleRate) / analyser.fftSize)
      },
    })
  })
}

/** The frequency the speaker gets, within the analyser's resolution. */
export async function expectTone(page: Page, frequency: number) {
  await expect
    .poll(
      async () => {
        const hz = await page.evaluate(() => (window as unknown as Tone).tone())
        return Math.abs(hz - frequency)
      },
      {
        timeout: 10_000,
        message: `Expected a tone within 20 Hz of ${frequency} Hz`,
      },
    )
    .toBeLessThan(20)
}
export type Tone = { tone(): number }

/** Everything in the player but its picture, and a subtitle drawn on it. */
const OVER_THE_PICTURE =
  '[data-player] > :not(video, canvas, :has(> canvas)) { visibility: hidden !important }'

/** The colors of a part of the player, given in shares of it, as a screenshot
 * shows them: `columns` by `rows` of them, however the picture gets there. */
export async function pictureAt(
  video: Locator,
  part: { x: number; y: number; width?: number; height?: number },
  [columns, rows]: readonly [number, number] = [1, 1],
) {
  const png = await video
    .locator('..')
    .screenshot({ style: OVER_THE_PICTURE, scale: 'css' })
  return video.evaluate(
    async (_, { png, part, columns, rows }) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
      const image = await createImageBitmap(new Blob([bytes]))
      const canvas = new OffscreenCanvas(columns, rows)
      const drawing = canvas.getContext('2d')!
      drawing.imageSmoothingEnabled = false
      drawing.drawImage(
        image,
        Math.round(part.x * image.width),
        Math.round(part.y * image.height),
        (part.width ?? 0) * image.width || 1,
        (part.height ?? 0) * image.height || 1,
        0,
        0,
        columns,
        rows,
      )
      const { data } = drawing.getImageData(0, 0, columns, rows)
      return Array.from({ length: columns * rows }, (_, at) =>
        Array.from(data.subarray(at * 4, at * 4 + 3)),
      )
    },
    { png: png.toString('base64'), part, columns, rows },
  )
}

/** The color at a point of the player, near enough to `color`. */
export async function expectColor(
  video: Locator,
  [x, y]: readonly [number, number],
  color: readonly number[],
) {
  const [shown] = await pictureAt(video, { x, y })
  const off = shown!.map((level, i) => Math.abs(level - color[i]!))
  expect(Math.max(...off), `shown: ${shown!.join()}`).toBeLessThan(12)
}

/** The picture moves, and the clock goes on. */
export async function expectMoving(video: Locator) {
  const frame = async () =>
    (await pictureAt(video, { x: 0, y: 0, width: 1, height: 1 }, [192, 108]))
      .flat()
      .join()
  const time = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const first = await frame()
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(time + 0.5)
  expect(await frame()).not.toBe(first)
}

export const position = (video: Locator) =>
  video.evaluate((v: HTMLVideoElement) => ({
    paused: v.paused,
    time: Math.round(v.currentTime),
  }))

/** The page finds a Chrome with no HEVC decoder, whatever this computer's
 * graphics card has. */
export const withoutHevc = (page: Page) =>
  page.addInitScript(() => {
    const hevc = /h(?:vc|ev)1/
    const supported = MediaSource.isTypeSupported.bind(MediaSource)
    MediaSource.isTypeSupported = (type) => !hevc.test(type) && supported(type)
    const decodes = VideoDecoder.isConfigSupported.bind(VideoDecoder)
    VideoDecoder.isConfigSupported = async (config) =>
      hevc.test(config.codec) ? { supported: false, config } : decodes(config)
    const media = HTMLMediaElement.prototype
    media.canPlayType = new Proxy(
      Reflect.get(media, 'canPlayType') as (type: string) => CanPlayTypeResult,
      {
        apply: (can, element, [type]: [string]) =>
          hevc.test(type) ? '' : Reflect.apply(can, element, [type]),
      },
    )
  })

/** The page finds a Chrome that says it decodes HEVC, and Dolby Vision when
 * `dolbyVision`, whatever this computer has. */
export const withHevc = (page: Page, dolbyVision = false) =>
  page.addInitScript((dolbyVision) => {
    const said = dolbyVision ? /h(?:vc|ev)1|dvh1/ : /h(?:vc|ev)1/
    const supported = MediaSource.isTypeSupported.bind(MediaSource)
    MediaSource.isTypeSupported = (type) => said.test(type) || supported(type)
  }, dolbyVision)

/** Where the box that says the time is, and how fast it goes. */
const HDR_BOX = { y: 0.05, perSecond: BOX_PER_SECOND }
const DOLBY_BOX = { y: 0.9, perSecond: 96 / 640 }

/** Where the clip's white box says the film is, in seconds. */
async function timeShown(video: Locator, { y, perSecond } = HDR_BOX) {
  const row = await pictureAt(
    video,
    { x: 0, y, width: 1, height: 0 },
    [1280, 1],
  )
  return row.findIndex(([red]) => red! > 128) / 1280 / perSecond
}

/** The picture is the one of the film's own time, to a frame or two: a
 * screenshot of a film that plays takes a moment. */
export async function expectPictureOf(video: Locator, time: number) {
  const box = (time - 0.001) % BOX_SECONDS
  await expect
    .poll(async () => Math.abs((await timeShown(video)) - box))
    .toBeLessThan(0.1)
}

/** The colors of a clip in Dolby Vision profile 5, each with where it is in a
 * grid of 32 by 18. They were compared with what libplacebo makes of the same
 * frames: within 2 levels. */
const DOLBY_COLORS = [
  { at: [5, 3], color: [200, 40, 40] },
  { at: [16, 3], color: [40, 160, 60] },
  { at: [26, 3], color: [40, 70, 200] },
  { at: [8, 9], color: [200, 80, 40] },
  { at: [24, 9], color: [128, 128, 128] },
  { at: [31, 14], color: [32, 32, 32] },
] as const

/** Every color of a profile 5 clip is right, whatever its frame. */
export async function expectDolbyColors(video: Locator) {
  const grid = await pictureAt(
    video,
    { x: 0, y: 0, width: 1, height: 1 },
    [32, 18],
  )
  for (const { at, color } of DOLBY_COLORS) {
    const shown = grid[at[1] * 32 + at[0]]!
    const off = shown.map((level, i) => Math.abs(level - color[i]!))
    expect(
      Math.max(...off),
      `${color.join()} shown: ${shown.join()}`,
    ).toBeLessThan(6)
  }
}

/** A paused clip in profile 5 shows the frame of `time`, in its colors. */
export async function expectDolbyFrame(video: Locator, time: number) {
  await video.evaluate((v: HTMLVideoElement, to) => {
    v.currentTime = to
  }, time)
  const frame = Math.floor(time * 24) / 24
  await expect
    .poll(async () => Math.abs((await timeShown(video, DOLBY_BOX)) - frame))
    .toBeLessThan(0.5 / 24)
  await expectDolbyColors(video)
}

export async function expectClipColors(video: Locator) {
  await expectColor(video, [0.25, 0.5], LEFT)
  await expectColor(video, [0.75, 0.5], RIGHT)
}

/** Runs `code` first in the worker that shows a drawn picture. */
const inShow = (page: Page, code: string) =>
  page.context().route('**/show-worker*.js', async (route) => {
    const response = await route.fetch()
    const body = `{ ${code} }\n` + (await response.text())
    await route.fulfill({ response, body })
  })

/** The page decodes some 70% of a film's 24 frames a second, as a slow
 * computer does: a thread takes 62 ms for each packet, and between keyframes
 * far apart (hdr-long.mkv) only one works. */
export const slowDecoder = (page: Page) =>
  inShow(
    page,
    `self.Worker = class extends Worker {
      free = 0
      postMessage(message, transfer) {
        const now = performance.now()
        const work = message.type === 'decode' ? 62 : 0
        this.free = Math.max(this.free, now) + work
        setTimeout(() => super.postMessage(message, transfer), this.free - now)
      }
    }`,
  )

/** The computer sleeps for an hour when the function it gives is called: the
 * clocks of the page and of the drawn picture jump together. */
export async function sleeper(page: Page) {
  const jump = `const now = performance.now.bind(performance)
    let slept = 0
    performance.now = () => now() + slept
    new BroadcastChannel('sleep').onmessage = () => (slept += 3_600_000)`
  await page.addInitScript(`{ ${jump} }`)
  await inShow(page, jump)
  return () =>
    page.evaluate(() => {
      new BroadcastChannel('sleep').postMessage('')
    })
}
