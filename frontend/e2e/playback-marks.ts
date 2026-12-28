import type { Locator, Page } from '@playwright/test'
import { MARK_SECONDS, MARKS } from './sustained-clip'
import { expect } from './support'

export type Track = 'eng' | 'ger'

/** What the page records about every video from its start: the stalls and
 * the presented frames. The source is asked with CORS, which it allows, so
 * the test may read the picture and the speaker; the player plays it the
 * same way. */
export function instrument(page: Page, origin: string) {
  return page.addInitScript((origin) => {
    const log = {
      firstFrame: 0,
      frames: 0,
      waiting: [] as Array<{ at: number; time: number; until?: number }>,
    }
    Object.assign(window, { sustained: log })
    const cors = (video: Element, url: unknown) => {
      if (video instanceof HTMLVideoElement && String(url).startsWith(origin))
        video.crossOrigin = 'anonymous'
    }
    const setAttribute = Reflect.get(
      Element.prototype,
      'setAttribute',
    ) as Element['setAttribute']
    Element.prototype.setAttribute = function (name, value) {
      if (name === 'src') cors(this, value)
      setAttribute.call(this, name, value)
    }
    const src = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      'src',
    )!
    Object.defineProperty(HTMLMediaElement.prototype, 'src', {
      ...src,
      set(this: HTMLMediaElement, value: string) {
        cors(this, value)
        src.set!.call(this, value)
      },
    })
    const watched = new WeakSet<HTMLVideoElement>()
    const watch = (video: HTMLVideoElement) => {
      if (watched.has(video) || !video.isConnected) return
      watched.add(video)
      const frame = () => {
        log.frames++
        log.firstFrame ||= performance.timeOrigin + performance.now()
        video.requestVideoFrameCallback(frame)
      }
      video.requestVideoFrameCallback(frame)
      video.addEventListener('waiting', () =>
        log.waiting.push({ at: Date.now(), time: video.currentTime }),
      )
      video.addEventListener('playing', () => {
        const last = log.waiting.at(-1)
        if (last && last.until === undefined) last.until = Date.now()
      })
    }
    new MutationObserver(() => {
      for (const video of document.querySelectorAll('video')) watch(video)
    }).observe(document, { childList: true, subtree: true })
  }, origin)
}

/** One subtitle cue per mark, "Marca k", served as the found subtitle. */
export async function markSubtitles(page: Page, duration: number) {
  const id = 'c'.repeat(32)
  const at = (seconds: number) =>
    new Date(seconds * 1000).toISOString().slice(11, 23)
  const cues = Array.from(
    { length: Math.ceil(duration / MARK_SECONDS) },
    (_, index) =>
      `${at(index * MARK_SECONDS)} --> ${at((index + 1) * MARK_SECONDS)}\nMarca ${index % MARKS}`,
  )
  await page.route(`**/api/legendas/${id}.vtt`, (route) =>
    route.fulfill({
      contentType: 'text/vtt',
      body: `WEBVTT\n\n${cues.join('\n\n')}\n`,
    }),
  )
  await page.route('**/api/tv/legendas', (route) =>
    route.fulfill({
      json: {
        delay: 0,
        subtitles: [
          {
            id,
            url: `/api/legendas/${id}.vtt`,
            language: 'pt-BR',
            match: 'hash',
          },
        ],
      },
    }),
  )
}

export type Log = {
  sustained: {
    firstFrame: number
    frames: number
    waiting: Array<{ at: number; time: number; until?: number }>
  }
}

/** Listens to the element from here on; `window.marks()` then reads the
 * mark the clock says, the picture shows, the speaker plays (as English and
 * as German) and the subtitle says. */
export function listen(video: Locator) {
  return video.evaluate(
    (v: HTMLVideoElement, [markSeconds, marks]) => {
      const context = new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 8192
      analyser.smoothingTimeConstant = 0
      context.createMediaElementSource(v).connect(analyser)
      analyser.connect(context.destination)
      void context.resume()
      const bins = new Float32Array(analyser.frequencyBinCount)
      const canvas = document.createElement('canvas')
      canvas.width = 16
      canvas.height = 9
      const paint = canvas.getContext('2d', { willReadFrequently: true })!
      const tone = () => {
        analyser.getFloatFrequencyData(bins)
        let loudest = 1
        for (let index = 2; index < bins.length; index++)
          if (bins[index]! > bins[loudest]!) loudest = index
        if (bins[loudest]! < -90) return undefined
        return (loudest * context.sampleRate) / analyser.fftSize
      }
      const asMark = (hz: number | undefined, base: number) =>
        hz === undefined ? null : Math.round((hz - base) / 100)
      Object.assign(window, {
        marks() {
          paint.drawImage(v, 0, 0, 16, 9)
          const [r, g, b] = paint.getImageData(8, 5, 1, 1).data
          const bit = (level: number | undefined) => (level! > 128 ? 1 : 0)
          // The line on screen: Chrome's own `activeCues` may lag (#2695).
          const line = document.querySelector(
            '[data-cue], .cues span',
          )?.textContent
          const hz = tone()
          return {
            time: v.currentTime,
            clock: Math.floor(v.currentTime / markSeconds) % marks,
            edge: v.currentTime % markSeconds,
            picture: bit(r) + 2 * bit(g) + 4 * bit(b),
            eng: asMark(hz, 400),
            ger: asMark(hz, 1300),
            subtitle: line ? Number(/Marca (\d)/.exec(line)?.[1]) : null,
          }
        },
      })
    },
    [MARK_SECONDS, MARKS] as const,
  )
}
type Marks = {
  time: number
  clock: number
  edge: number
  picture: number
  eng: number | null
  ger: number | null
  subtitle: number | null
}

/** Reads the marks away from a mark's edge (the picture, the analyser and
 * the line each lag a little there) and expects the three to agree with the
 * clock on `track`. A failure lists every reading and the ms it took, since
 * the last one alone hides one that hung (#2695). */
export async function expectMarks(page: Page, track: Track) {
  const read = () =>
    page.evaluate(() => (window as unknown as { marks(): Marks }).marks())
  let marks = await read()
  const readings: string[] = []
  const agree = expect(async () => {
    const began = Date.now()
    marks = await read()
    readings.push(`${Date.now() - began} ms ${JSON.stringify(marks)}`)
    const away = marks.edge > 1 && marks.edge < MARK_SECONDS - 1
    const { clock } = marks
    expect({ away, ...marks }).toMatchObject({
      away: true,
      picture: clock,
      [track]: clock,
      subtitle: clock,
    })
  }).toPass({ timeout: 10_000, intervals: [100] })
  await agree.catch((error: unknown) => {
    console.log(`marks on ${track}:\n${readings.join('\n')}`)
    throw error
  })
  return marks
}
