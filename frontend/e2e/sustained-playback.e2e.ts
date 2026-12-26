import { createReadStream, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import type { CDPSession, Locator, Page, TestInfo } from '@playwright/test'
import { MARK_SECONDS, MARKS } from './sustained-clip'
import {
  expect,
  loginAsBruno,
  onMobileData,
  reactHydrated,
  test,
} from './support'

// Sustained playback (#2579, map #2567): a film plays a marked clip
// (sustained-clip.ts) from a server of the test's own, standing for the
// authorized source on the internet, never the Finder server. Each mark
// shows in the picture, the speaker and the subtitle; the test reads all
// three against the clock while it watches, seeks near the start, the
// middle and the end, loses the connection and leaves, and measures what a
// viewer would feel: time to the first frame, bytes moved by then, stalls,
// dropped frames and memory. Played as the browser opens it (direct) and
// with the German track read from the file on the device (processing, the
// MSE path of #2570).
//
// CI watches the committed 60 s clip for a few seconds. A long run takes
// its own clip and time, and writes the report:
//   SUSTAINED_CLIP=/path/45min-1080.mkv SUSTAINED_SECONDS=2700 \
//   SUSTAINED_REPORT=/path/report pnpm e2e sustained-playback.e2e.ts

const CLIP =
  process.env.SUSTAINED_CLIP ?? `${import.meta.dirname}/sustained.mkv`
/** The committed clip's length; ffprobe reads another clip's (CI has none). */
const COMMITTED_SECONDS = 60
const WATCH = Number(process.env.SUSTAINED_SECONDS ?? 12)
/** How often a long run reads the marks and the memory. */
const SAMPLE_EVERY = Math.min(30, Math.max(3, WATCH / 4))

test.describe.configure({ mode: 'default' })

type Track = 'eng' | 'ger'

type Counter = {
  file: string
  rate: number
  state: { served: number; open: number }
  timeline: Array<[number, number]>
}

/** Sends `start`..`end` of the file at the counter's rate, counting it. */
async function pace(
  { file, rate, state, timeline }: Counter,
  start: number,
  end: number,
  response: ServerResponse,
) {
  state.open++
  const began = Date.now()
  let sent = 0
  try {
    for await (const chunk of createReadStream(file, {
      start,
      end,
      highWaterMark: 32 * 1024,
    }) as AsyncIterable<Buffer>) {
      if (response.destroyed) break
      const due = began + (sent / rate) * 1000 - Date.now()
      if (due > 0) await new Promise((wake) => setTimeout(wake, due))
      if (!response.write(chunk) && !response.destroyed)
        await new Promise<void>((drained) => {
          // A dropped connection never drains: it closes.
          const done = () => {
            response.off('drain', done)
            response.off('close', done)
            drained()
          }
          response.on('drain', done)
          response.on('close', done)
        })
      sent += chunk.length
      state.served += chunk.length
      timeline.push([Date.now(), state.served])
    }
    response.end()
  } catch {
    response.destroy()
  } finally {
    state.open--
  }
}

/** The source's server: it sends the clip by ranges at `rate` bytes a
 * second (twice the clip's own rate unless told), counts what left, and can
 * drop every connection for a while: a request meanwhile is refused, or
 * held until the connection is back. */
async function clipServer(file: string, duration: number) {
  const size = statSync(file).size
  const rate = Number(process.env.SUSTAINED_RATE ?? (2 * size) / duration)
  const sockets = new Set<Socket>()
  const state = {
    served: 0,
    requests: 0,
    refused: 0,
    open: 0,
    cutUntil: 0,
    hold: false,
  }
  const timeline: Array<[number, number]> = []
  const server: Server = createServer((request, response) => {
    const serve = () => {
      if (request.socket.destroyed) return
      state.requests++
      send(request.headers.range, response)
    }
    const wait = state.cutUntil - Date.now()
    if (wait <= 0) return serve()
    state.refused++
    if (state.hold) setTimeout(serve, wait)
    else request.socket.destroy()
  })
  server.on('connection', (socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
  })
  function send(range: string | undefined, response: ServerResponse) {
    const [, from, to] = /^bytes=(\d+)-(\d*)/.exec(range ?? '') ?? []
    const start = Number(from ?? 0)
    const end = Math.min(to ? Number(to) : size - 1, size - 1)
    response.writeHead(range ? 206 : 200, {
      'content-type': 'video/x-matroska',
      'accept-ranges': 'bytes',
      'content-length': end + 1 - start,
      ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}),
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range',
    })
    void pace({ file, rate, state, timeline }, start, end, response)
  }
  await new Promise<void>((ready) => server.listen(0, 'localhost', ready))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://localhost:${port}/clip.mkv`,
    size,
    state,
    /** Connections the browser still holds to the source. */
    connections: () => sockets.size,
    /** Bytes that had left by `at` (epoch ms). */
    servedBy: (at: number) =>
      timeline.findLast(([time]) => time <= at)?.[1] ?? 0,
    cut(ms: number, hold = false) {
      state.cutUntil = Date.now() + ms
      state.hold = hold
      for (const socket of sockets) socket.destroy()
    },
    close: () =>
      new Promise((done) => {
        for (const socket of sockets) socket.destroy()
        server.close(done)
      }),
  }
}
type ClipServer = Awaited<ReturnType<typeof clipServer>>

/** What the page records about every video from its start: the stalls and
 * the presented frames. The source is asked with CORS, which it allows, so
 * the test may read the picture and the speaker; the player plays it the
 * same way. */
function instrument(page: Page, origin: string) {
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
async function markSubtitles(page: Page, duration: number) {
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

/** The film plays the clip from `clip`; nothing she does is saved. */
async function playClip(page: Page, clip: ClipServer) {
  await page.route('**/api/tv/posicao', (route) => {
    const sample = route.request().postDataJSON() as { position?: number }
    return route.fulfill({
      json: { position: sample.position ?? 0, revisions: [] },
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
        url: clip.url,
        remux: false,
        sourceDetails: undefined,
      },
    })
  })
  await page.goto('/filme/tt9000101')
  const start = page.getByRole('button', {
    name: /Assistir filme|Continuar de/,
  })
  await reactHydrated(start)
  const pressed = Date.now()
  await start.click()
  const video = page.getByLabel('Reprodução do filme')
  await expect
    .poll(() =>
      page.evaluate(() => (window as unknown as Log).sustained.frames),
    )
    .toBeGreaterThan(1)
  const firstFrame = await page.evaluate(
    () => (window as unknown as Log).sustained.firstFrame,
  )
  return {
    video,
    startup: Math.round(firstFrame - pressed),
    bytesAtFirstFrame: clip.servedBy(firstFrame),
  }
}
type Log = {
  sustained: {
    firstFrame: number
    frames: number
    waiting: Array<{ at: number; time: number; until?: number }>
  }
}

/** Listens to the element from here on; `window.marks()` then reads the
 * mark the clock says, the picture shows, the speaker plays (as English and
 * as German) and the subtitle says. */
function listen(video: Locator) {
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
          const line = document.querySelector('[data-cue]')?.textContent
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
async function expectMarks(page: Page, track: Track) {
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

/** Time goes on and two frames differ. */
async function expectMoving(video: Locator) {
  const time = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const frames = await video
    .page()
    .evaluate(() => (window as unknown as Log).sustained.frames)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(time + 1)
  expect(
    await video
      .page()
      .evaluate(() => (window as unknown as Log).sustained.frames),
  ).toBeGreaterThan(frames + 10)
}

const seekTo = (video: Locator, time: number) =>
  video.evaluate((v: HTMLVideoElement, time) => {
    v.currentTime = time
    return v.play()
  }, time)

/** The memory the page holds: its JavaScript heap, the media it buffered
 * and, on Linux, the resident memory of every process of this browser. */
async function memory(cdp: CDPSession, video: Locator) {
  const { metrics } = await cdp.send('Performance.getMetrics')
  const heap = metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0
  const media = await video.evaluate((v: HTMLVideoElement) => {
    let buffered = 0
    for (let index = 0; index < v.buffered.length; index++)
      buffered += v.buffered.end(index) - v.buffered.start(index)
    const quality = v.getVideoPlaybackQuality()
    return {
      buffered,
      dropped: quality.droppedVideoFrames,
      decoded: quality.totalVideoFrames,
    }
  })
  return {
    heapMb: Math.round(heap / 1e5) / 10,
    rssMb: await browserRss(video.page()),
    ...media,
  }
}

/** The resident memory of every process of this browser (Linux only). */
async function browserRss(page: Page) {
  const browser = page.context().browser()
  if (process.platform !== 'linux' || !browser) return undefined
  const { readFileSync } = await import('node:fs')
  const session = await browser.newBrowserCDPSession()
  const { processInfo } = await session.send('SystemInfo.getProcessInfo')
  await session.detach()
  const kb = processInfo.reduce((sum, { id }) => {
    try {
      const status = readFileSync(`/proc/${id}/status`, 'utf8')
      return sum + Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0)
    } catch {
      return sum
    }
  }, 0)
  return Math.round(kb / 1024)
}

/** Picks the German track the browser does not list: the player reads it
 * from the file and plays it through its own buffer. */
async function chooseGerman(page: Page, video: Locator) {
  await page.getByRole('button', { name: 'Voz', exact: true }).click()
  const panel = page.getByRole('dialog', { name: 'Voz', exact: true })
  const began = Date.now()
  await panel.getByRole('radio', { name: /^Alemão/ }).click()
  await expect(video).toHaveAttribute('src', /^blob:/)
  const switched = Date.now() - began
  await page.keyboard.press('Escape')
  await video.evaluate((v: HTMLVideoElement) => v.play())
  await expectMarks(page, 'ger')
  return switched
}

type Sample = Awaited<ReturnType<typeof memory>> & { at: number; time: number }

/** Watches for WATCH seconds, reading the marks and the memory as it goes. */
async function watch(
  page: Page,
  cdp: CDPSession,
  video: Locator,
  track: Track,
) {
  const samples: Sample[] = []
  const until = Date.now() + WATCH * 1000
  while (Date.now() < until) {
    const marks = await expectMarks(page, track)
    samples.push({
      at: Date.now(),
      time: Math.round(marks.time),
      ...(await memory(cdp, video)),
    })
    await page.waitForTimeout(Math.min(SAMPLE_EVERY * 1000, until - Date.now()))
  }
  return samples
}

/** Seeks 20 s back (past what the page keeps behind the playhead, after
 * where its copy started), then near the middle, the end and the start;
 * each lands on the mark of its time, moving. */
async function seeks(page: Page, video: Locator, track: Track) {
  const [duration, now] = await video.evaluate((v: HTMLVideoElement) => [
    v.duration,
    v.currentTime,
  ])
  const times: Record<string, number> = {}
  for (const [name, time] of [
    ['back', now! - 20],
    ['middle', duration! / 2],
    ['end', duration! - 12],
    ['start', 3],
  ] as const) {
    const began = Date.now()
    await seekTo(video, Math.floor(time / MARK_SECONDS) * MARK_SECONDS + 1.5)
    await expectMarks(page, track)
    times[name] = Date.now() - began
    await expectMoving(video)
  }
  return times
}

/** Early on, while the page still reads the file, the connection drops for
 * 8 s, longer than what is buffered: playback waits and goes on through
 * the gap at the same point, on the same track. */
async function dropped(
  page: Page,
  video: Locator,
  clip: ClipServer,
  track: Track,
) {
  const before = await video.evaluate((v: HTMLVideoElement) => v.currentTime)
  const began = Date.now()
  clip.cut(8000)
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
      timeout: 60_000,
    })
    .toBeGreaterThan(before + 10)
  const recovered = Date.now() - began
  await expectMarks(page, track)
  return recovered
}

/** The connection drops for `ms` and, once a read has failed against it,
 * she seeks to `time`, out of what the page buffered. */
async function seekWhileDropped(
  video: Locator,
  clip: ClipServer,
  { ms, time, hold }: { ms: number; time: number; hold?: boolean },
) {
  const refused = clip.state.refused
  clip.cut(ms, hold)
  await expect.poll(() => clip.state.refused).toBeGreaterThan(refused)
  await video.evaluate((v: HTMLVideoElement, time) => {
    v.currentTime = time
    void v.play()
  }, time)
}

/** Plays on from `time`, more than a second past it. */
const playsPast = (video: Locator, time: number) =>
  expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
      timeout: 60_000,
    })
    .toBeGreaterThan(time + 1)

/** Leaving the film stops the transfer: every response ends, then the
 * browser closes every connection to the source, so no byte can leave. */
async function leave(page: Page, clip: ClipServer) {
  await page.goto('/')
  await expect.poll(() => clip.state.open, { timeout: 10_000 }).toBe(0)
  const served = clip.state.served
  const requests = clip.state.requests
  // An idle keep-alive connection closes by the server's own timeout.
  await expect.poll(() => clip.connections(), { timeout: 15_000 }).toBe(0)
  expect(clip.state.served).toBe(served)
  expect(clip.state.requests).toBe(requests)
}

function report(info: TestInfo, name: string, result: object) {
  const body = JSON.stringify(result, null, 2)
  console.log(`sustained ${name}: ${JSON.stringify(result)}`)
  void info.attach(name, { body, contentType: 'application/json' })
  const folder = process.env.SUSTAINED_REPORT
  if (folder) writeFileSync(`${folder}/${name}-${info.project.name}.json`, body)
}

/** The clip's length in seconds, as ffprobe reads it. */
async function clipSeconds(file: string) {
  if (!process.env.SUSTAINED_CLIP) return COMMITTED_SECONDS
  const { execFileSync } = await import('node:child_process')
  const args = ['-v', 'error', '-show_entries', 'format=duration']
  return Number(
    execFileSync('ffprobe', [...args, '-of', 'csv=p=0', file], {
      encoding: 'utf8',
    }).trim(),
  )
}

/** Every audio or video answer from anywhere but the source: the Finder
 * server must send none. */
function mediaElsewhere(page: Page, clip: ClipServer) {
  const urls: string[] = []
  page.on('response', (response) => {
    const type = response.headers()['content-type'] ?? ''
    if (/^(video|audio)\//.test(type) && !response.url().startsWith(clip.url))
      urls.push(response.url())
  })
  return urls
}

/** The whole viewing in one mode, and what it measured. */
async function viewing(page: Page, clip: ClipServer, mode: Mode) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Performance.enable')
  const first = await playClip(page, clip)
  expect(first.bytesAtFirstFrame).toBeLessThan(clip.size / 2)
  await listen(first.video)
  await expectMarks(page, 'eng')
  const track: Track = mode === 'direct' ? 'eng' : 'ger'
  const switchMs =
    mode === 'processing' ? await chooseGerman(page, first.video) : undefined
  const recoveryMs = await dropped(page, first.video, clip, track)
  const samples = await watch(page, cdp, first.video, track)
  const seekMs = await seeks(page, first.video, track)
  const final = await memory(cdp, first.video)
  const log = await page.evaluate(() => (window as unknown as Log).sustained)
  return { first, switchMs, recoveryMs, samples, seekMs, final, log }
}
type Mode = 'direct' | 'processing'
type Viewing = Awaited<ReturnType<typeof viewing>>

function summary(clip: ClipServer, seen: Viewing) {
  const { first, final, log, samples } = seen
  return {
    clip: CLIP.split('/').at(-1),
    clipMb: Math.round(clip.size / 1e5) / 10,
    watchedSeconds: WATCH,
    startupMs: first.startup,
    bytesAtFirstFrame: first.bytesAtFirstFrame,
    switchMs: seen.switchMs,
    seekMs: seen.seekMs,
    recoveryMs: seen.recoveryMs,
    stalls: log.waiting.map((w) => ({
      time: Math.round(w.time),
      ms: w.until ? w.until - w.at : null,
    })),
    frames: {
      presented: log.frames,
      dropped: final.dropped,
      decoded: final.decoded,
    },
    heapGrowthMb: Math.round((final.heapMb - samples[0]!.heapMb) * 10) / 10,
    servedMb: Math.round(clip.state.served / 1e5) / 10,
    requests: clip.state.requests,
    samples,
    final,
  }
}

for (const mode of ['direct', 'processing'] as const)
  test(`a long viewing (${mode}) keeps picture, sound and subtitle on time from the source alone, through seeks and a dropped connection, and stops when she leaves`, async ({
    page,
  }, info) => {
    test.setTimeout((WATCH + 240) * 1000)
    const duration = await clipSeconds(CLIP)
    const clip = await clipServer(CLIP, duration)
    try {
      const elsewhere = mediaElsewhere(page, clip)
      await onMobileData(page)
      await instrument(page, new URL(clip.url).origin)
      await markSubtitles(page, duration)
      await loginAsBruno(page)
      const seen = await viewing(page, clip, mode)
      await leave(page, clip)
      expect(elsewhere).toEqual([])
      // The page's own buffer holds 30 s ahead on mobile data and 15 s
      // behind while she watches (film-ahead.ts), however long the file.
      if (mode === 'processing')
        for (const sample of seen.samples)
          expect(sample.buffered).toBeLessThan(50)
      report(info, mode, summary(clip, seen))
    } finally {
      await clip.close()
    }
  })

test('a seek while the connection is down plays the chosen track at her seek once it is back, and a drop past the stall watch gives the file its own audio back and says so (#2609)', async ({
  page,
}) => {
  test.setTimeout(180_000)
  const clip = await clipServer(CLIP, await clipSeconds(CLIP))
  try {
    await onMobileData(page)
    await instrument(page, new URL(clip.url).origin)
    await markSubtitles(page, COMMITTED_SECONDS)
    await loginAsBruno(page)
    const { video } = await playClip(page, clip)
    await listen(video)
    await expectMarks(page, 'eng')
    await chooseGerman(page, video)

    // An 8 s drop: the copy restarts at her seek, not where the read stopped.
    await seekWhileDropped(video, clip, { ms: 8000, time: 46.5 })
    await playsPast(video, 46.5)
    await expect(video).toHaveAttribute('src', /^blob:/)
    await expectMarks(page, 'ger')

    // Longer than the stall watch, its requests held meanwhile: the
    // player's recovery gives the file its own audio, the Voz panel says
    // why, and the file plays on once the connection is back.
    await seekWhileDropped(video, clip, { ms: 20_000, time: 21.5, hold: true })
    await page.getByRole('button', { name: 'Voz', exact: true }).click()
    const audio = page
      .getByRole('dialog', { name: 'Voz', exact: true })
      .getByRole('group', { name: 'Voz', exact: true })
    await expect(audio.getByRole('alert')).toContainText(
      'A faixa escolhida parou de carregar.',
      { timeout: 30_000 },
    )
    await expect(audio.getByRole('radio', { name: /^Inglês$/ })).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(video).toHaveAttribute('src', clip.url)
    await playsPast(video, 21.5)
    await expectMarks(page, 'eng')
  } finally {
    await clip.close()
  }
})

test('a second seek while the file opens again keeps the chosen track, at the last seek', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const clip = await clipServer(CLIP, await clipSeconds(CLIP))
  try {
    await onMobileData(page)
    await instrument(page, new URL(clip.url).origin)
    await markSubtitles(page, COMMITTED_SECONDS)
    await loginAsBruno(page)
    const { video } = await playClip(page, clip)
    await listen(video)
    await chooseGerman(page, video)
    // A read is refused, then the seek opens the file again and that read is
    // held: the second seek comes before the file is open.
    clip.cut(6000)
    const refused = clip.state.refused
    await expect.poll(() => clip.state.refused).toBeGreaterThan(refused)
    clip.state.hold = true
    for (const time of [34.5, 46.5]) {
      const asked = clip.state.refused
      await video.evaluate((v: HTMLVideoElement, time) => {
        v.currentTime = time
        void v.play().catch(() => undefined)
      }, time)
      if (time === 34.5)
        await expect.poll(() => clip.state.refused).toBeGreaterThan(asked)
    }
    await playsPast(video, 46.5)
    await expect(video).toHaveAttribute('src', /^blob:/)
    await expectMarks(page, 'ger')
  } finally {
    await clip.close()
  }
})
