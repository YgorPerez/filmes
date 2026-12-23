import type { Locator, Page } from '@playwright/test'
import { GOOGLE_PORT } from './servers'
import { shownSubtitle } from './playback-support'
import { expect, reactHydrated } from './support'

// A film whose file has tracks the page reads itself, and what the speaker
// gets of it (`embedded-audio.e2e.ts`, `extension.e2e.ts`).

export const ENGLISH = 440
export const GERMAN = 880
export const COMMENTARY = 1320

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
    startsWithin,
  }: {
    /** The profile's audio: what the title's original is, here. */
    language?: string
    position?: number
    /** The server says a browser may not open it (#2764). */
    remux?: boolean
    /** A Real-Debrid link with a converted version, and the languages the
     * addons name (#2879). */
    converted?: string[]
    /** How long the picture may take, in ms, when the page converts it: the
     * CI has no graphics card, so its processor decodes, colours and encodes
     * (#3138). */
    startsWithin?: number
  } = {},
) {
  await page.route('**/api/tv/posicao', (route) => {
    const sample = route.request().postDataJSON() as { position?: number }
    return route.fulfill({
      json: { position: sample.position ?? position, revisions: [] },
    })
  })
  await page.route('**/api/tv/assistida', (route) =>
    route.fulfill({ json: {} }),
  )
  await page.route('**/api/tv/resolver', async (route) => {
    const original = (await (await route.fetch()).json()) as object
    await route.fulfill({
      json: {
        ...original,
        url: new URL(file, `http://localhost:${GOOGLE_PORT}/`).href,
        remux,
        originalAudio: language && [language],
        sourceDetails: undefined,
        ...(converted && { download: 'E2EDOWNLOAD1', audio: converted }),
      },
    })
  })
  await page.route('**/api/tv/conversao', (route) =>
    route.fulfill({
      json: {
        url: `http://localhost:${GOOGLE_PORT}/converted/{audio}/{subtitles}/{audioCodec}/{quality}.{format}`,
        duration: 40,
        video: 'h264',
        audio: [
          { track: 'eng1', language: 'eng', codec: 'aac', channels: 1 },
          { track: 'ger1', language: 'ger', codec: 'aac', channels: 1 },
        ],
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
  if (!(await panel.isVisible()))
    await page.getByRole('button', { name: 'Voz', exact: true }).click()
  return panel.getByRole('group', { name: 'Voz', exact: true })
}

/** Listens to the element from here on: an analyser behind it, its louder
 * frequency read on demand (`window.tone()`). */
export async function listen(video: Locator) {
  await video.evaluate((v: HTMLVideoElement) => {
    const context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 8192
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
    .poll(() => page.evaluate(() => (window as unknown as Tone).tone()), {
      timeout: 10_000,
    })
    .toBeGreaterThan(frequency - 20)
  await expect
    .poll(() => page.evaluate(() => (window as unknown as Tone).tone()))
    .toBeLessThan(frequency + 20)
}
export type Tone = { tone(): number }

/** The picture moves: two frames a half second apart differ, and the
 * clock goes on. */
export async function expectMoving(video: Locator) {
  const frame = () =>
    video.evaluate((v: HTMLVideoElement) => {
      const canvas = document.createElement('canvas')
      canvas.width = 48
      canvas.height = 27
      const context = canvas.getContext('2d')!
      context.drawImage(v, 0, 0, canvas.width, canvas.height)
      return Array.from(
        context.getImageData(0, 0, canvas.width, canvas.height).data,
      ).join()
    })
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
