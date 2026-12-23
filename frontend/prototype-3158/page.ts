// PROTOTYPE (#3158), throwaway. Starts a clip the way of today or drawn, and
// measures: `window.lab`, driven by run.ts.

import { openFile } from '../src/ui/embedded-audio-stream'
import { DrawnFilm, type Options } from './drawn-film'
import { now } from './protocol'

const video = document.querySelector('video')!
const canvas = document.querySelector('canvas')!
const DEFAULTS: Options = { lanes: 6, cap: 24, resume: 4, alone: true, hold: 'rate', hidden: 'keep' }

/** Gaps of the page's own thread, by a message that comes back at once. */
const gaps: { at: number; ms: number }[] = []
const beat = new MessageChannel()
let last = performance.now()
beat.port1.onmessage = () => {
  const t = performance.now()
  if (t - last > 20) gaps.push({ at: now(), ms: t - last })
  last = t
  // A breath: a loop with none is load of its own.
  setTimeout(() => {
    last = Math.max(last, performance.now() - 0)
    beat.port2.postMessage(0)
  }, 4)
}
/** setTimeout's own wait hides a freeze: long tasks tell those. */
const tasks: { at: number; ms: number }[] = []
new PerformanceObserver((list) => {
  for (const e of list.getEntries())
    tasks.push({ at: performance.timeOrigin + e.startTime, ms: e.duration })
}).observe({ entryTypes: ['longtask'] })
let animation = performance.now()
const frameGaps: { at: number; ms: number }[] = []
const watch = () => {
  const t = performance.now()
  if (t - animation > 50) frameGaps.push({ at: now(), ms: t - animation })
  animation = t
  requestAnimationFrame(watch)
}
requestAnimationFrame(watch)

/** The frame number written in the picture's top, as bright and dark boxes. */
const strip = document.createElement('canvas')
strip.width = 20
strip.height = 1
const pen = strip.getContext('2d', { willReadFrequently: true })!
function numberOn(source: HTMLVideoElement | HTMLCanvasElement) {
  const w = source instanceof HTMLVideoElement ? source.videoWidth : source.width
  if (!w) return -1
  const box = w / 20
  pen.drawImage(source, 0, box * 0.3, w, box * 0.4, 0, 0, 20, 1)
  const { data } = pen.getImageData(0, 0, 20, 1)
  let n = 0
  for (let k = 0; k < 10; k++) if (data[k * 8 + 1]! > 110) n += 1 << k
  return n
}

type Sample = { at: number; time: number; n: number; held: boolean; paused: boolean; seeking: boolean }
const samples: Sample[] = []
let film: DrawnFilm | undefined
let sampling = false

const lab = {
  video,
  samples,
  get film() {
    return film
  },
  /** Starts `url`; when its first frame shows and its time moves. */
  async start(variant: 'today' | 'drawn', url: string, options: Partial<Options> = {}) {
    canvas.hidden = variant === 'today'
    const began = now()
    let first = 0
    let moving = 0
    const poll = setInterval(() => {
      if (!moving && video.currentTime > 0) moving = now()
    }, 5)
    const shown = new Promise<void>((resolve) => {
      if (variant === 'today')
        video.requestVideoFrameCallback(() => {
          first = now()
          resolve()
        })
      else {
        film = new DrawnFilm(video, canvas, { ...DEFAULTS, ...options })
        film.heard = (message) => {
          if (message.type !== 'shown' || first) return
          // As late as a frame callback says it: the next frame of the page.
          requestAnimationFrame(() => {
            if (!first) first = now()
            resolve()
          })
        }
      }
    })
    let failure: string | undefined
    if (variant === 'today') {
      const file = (await openFile(url))!
      await file.start(video, file.tracks[0]!.id, 0, (reason) => (failure = reason))
    } else await film!.start(url)
    void video.play()
    await shown
    while (!moving) await new Promise((resolve) => setTimeout(resolve, 5))
    clearInterval(poll)
    // Three seconds of film after the start, for the freezes.
    await new Promise((resolve) => setTimeout(resolve, 3000))
    const worst = (list: { at: number; ms: number }[], until = Infinity) =>
      Math.round(Math.max(0, ...list.filter((g) => g.at >= began - 60 && g.at < until).map((g) => g.ms)))
    return {
      failure,
      first: Math.round(first - began),
      moving: Math.round(moving - began),
      longTask: worst(tasks),
      longTaskToStart: worst(tasks, moving),
      longTaskSum: Math.round(tasks.reduce((sum, t) => sum + (t.at >= began ? t.ms : 0), 0)),
      frameGap: worst(frameGaps),
      beatGap: worst(gaps),
      timeAfter3s: +video.currentTime.toFixed(2),
      played: +((now() - moving) / 1000).toFixed(2),
      quality: variant === 'today' ? { ...copyQuality() } : undefined,
    }
  },
  sample(on: boolean) {
    if (on === sampling) return
    sampling = on
    const loop = () => {
      if (!sampling) return
      const n = numberOn(canvas.hidden ? video : canvas)
      samples.push({
        at: now(),
        time: video.currentTime,
        n,
        held: film?.held ?? false,
        paused: video.paused,
        seeking: video.seeking,
      })
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  },
  /** The element goes again after a seek, or `limit` ms went by. */
  async settle(limit = 6000) {
    const until = now() + limit
    await new Promise((resolve) => setTimeout(resolve, 60))
    while ((film!.held || video.seeking) && now() < until)
      await new Promise((resolve) => setTimeout(resolve, 10))
  },
  number: () => numberOn(canvas.hidden ? video : canvas),
  now,
  colour(across: number) {
    const source = canvas.hidden ? video : canvas
    const w = canvas.hidden ? video.videoWidth : canvas.width
    const h = canvas.hidden ? video.videoHeight : canvas.height
    pen.drawImage(source, w * across, h / 2, 1, 1, 0, 0, 1, 1)
    return [...pen.getImageData(0, 0, 1, 1).data]
  },
  stats: () =>
    new Promise((resolve) => {
      const before = film!.heard
      film!.heard = (m) => {
        if (m.type !== 'stats') return before?.(m)
        film!.heard = before
        resolve(m.stats)
      }
      film!.test({ type: 'stats' })
    }),
  renderer() {
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    return info ? gl!.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'no WebGL'
  },
}
const copyQuality = () => {
  const q = video.getVideoPlaybackQuality()
  return { total: q.totalVideoFrames, dropped: q.droppedVideoFrames }
}
Object.assign(window, { lab })
beat.port2.postMessage(0)
export type Lab = typeof lab
