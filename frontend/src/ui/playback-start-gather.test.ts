// @vitest-environment happy-dom
// What the watcher says of a `<video>` when the browser says little of it, or
// when the page is hidden (#4323). The whole players are in
// `web-start.test.tsx` and `tv-page/starts.test.ts`.
import { startOutcome, type StartReport } from '@filmes/finder/playback-start'
import { playbackStarts } from '@filmes/finder/playback-start-gather'
import {
  entersMoving,
  movesByItself,
} from '@filmes/finder/playback-start-watch'
import { readBy, readFilm } from '@filmes/finder/media-reading'
import { startClock } from '@filmes/finder/start-intent'
import { afterEach, beforeEach, expect, it, vi } from 'vite-plus/test'
import { filmingVideo, type Says } from './filming-video.fixture'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  Reflect.deleteProperty(document, 'hidden')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const UNMEASURED = { verdict: 'inconclusive', reason: 'unmeasured' }

function hide(value: boolean) {
  Object.defineProperty(document, 'hidden', { value, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}

/** She asks for a film, `ago` before the watcher first looks at it. */
function asked(says?: Says, ago = 0) {
  const told = new Map<string, StartReport>()
  const reports: StartReport[] = []
  let ids = 0
  const starts = playbackStarts(
    (sample) => ({ id: String(++ids), mode: 'computer', sample, events: [] }),
    (report) => {
      reports.push(report)
      told.set(report.id, report)
    },
  )
  const screen = filmingVideo(says)
  const begin = () => starts.begin({ trigger: 'play', at: startClock() - ago })
  begin()
  starts.watch(screen.video)
  return {
    ...screen,
    reports,
    starts,
    begin,
    outcomes: () =>
      [...told.values()].map((report) =>
        startOutcome('events' in report ? report.events : []),
      ),
  }
}

function expectPendingSummary(starts: ReturnType<typeof playbackStarts>) {
  // Only the sampler and the pending delivery remain after judgment.
  expect(vi.getTimerCount()).toBe(2)
  starts.left()
  expect(vi.getTimerCount()).toBe(0)
}

it('a film whose sound this browser never counts ends unmeasured', async () => {
  const { film, video, run, starts, outcomes } = asked()
  film.sound = false
  await run(1000)
  await video.play()
  await run(20_000)
  expect(outcomes()).toMatchObject([UNMEASURED])
  expectPendingSummary(starts)
})

it('the next file, tried after a sound nobody counted, is no stall', async () => {
  const { film, video, run, starts, outcomes } = asked()
  film.sound = false
  await video.play()
  await run(6000)
  starts.retry()
  expect(outcomes()).toMatchObject([UNMEASURED])
})

/** Another file, ready beside the film, in the place of the one that plays. */
async function replaced(plays: boolean) {
  const { film, video, run, starts, outcomes } = asked()
  await video.play()
  await run(6000)
  const next = filmingVideo()
  starts.replace()
  // The one that leaves stops by itself, and so nobody hears it.
  video.pause()
  movesByItself(next.video)
  next.video.currentTime = 6
  starts.watch(next.video)
  film.goes = next.film.goes = next.film.picture = plays
  await next.video.play()
  await next.run(6000)
  return outcomes()
}

it('a file that takes the place of the one that plays is the same start, with no stop', async () => {
  expect(await replaced(true)).toMatchObject([
    { verdict: 'passed', retries: 1 },
  ])
})

it('one whose picture does not come in time is a stop', async () => {
  expect(await replaced(false)).toMatchObject([
    { verdict: 'missed', reason: 'stalled', retries: 1 },
  ])
})

it('a film whose frames nobody tells ends unmeasured, with her still there', async () => {
  const { video, run, starts, outcomes } = asked({ frames: 'none' })
  await video.play()
  await run(20_000)
  expect(outcomes()).toMatchObject([UNMEASURED])
  expectPendingSummary(starts)
})

it('a silent film in a browser that counts sound is a miss, and the watch ends', async () => {
  const { film, video, run, begin, starts, outcomes } = asked()
  await video.play()
  await run(12_000)
  begin()
  film.sound = false
  video.load()
  starts.watch(video)
  await run(25_000)
  expect(outcomes()).toMatchObject([
    { verdict: 'passed' },
    { verdict: 'missed', reason: 'slow' },
  ])
  expectPendingSummary(starts)
})

it.each([
  [7600, { verdict: 'passed' }],
  // Seen at 8,100: it began on either side of the eight seconds.
  [7900, UNMEASURED],
  [8150, { verdict: 'missed', reason: 'slow' }],
])(
  'with only a count of the frames, a film that begins at %i ms',
  async (begins, outcome) => {
    const { video, run, outcomes } = asked({ frames: 'count' }, 100)
    await run(begins - 100)
    await video.play()
    await run(13_000)
    expect(outcomes()).toMatchObject([outcome])
  },
)

it('a first frame alone is no picture that moves', async () => {
  const { film, video, run, outcomes } = asked({ frames: 'count' })
  await run(500)
  await video.play()
  await run(50)
  film.picture = false
  await run(1000)
  expect(outcomes()).toMatchObject([{ verdict: 'undecided', waiting: true }])
})

it('a page hidden while she waits is not judged, whenever the film comes', async () => {
  const { video, run, outcomes } = asked()
  await run(3000)
  hide(true)
  await run(1000)
  hide(false)
  await run(6000)
  await video.play()
  await run(12_000)
  expect(outcomes()).toMatchObject([UNMEASURED])
})

it('nor is a start asked for in a hidden page', async () => {
  hide(true)
  const { outcomes, run } = asked()
  await run(1000)
  expect(outcomes()).toMatchObject([UNMEASURED])
})

it('a wait past eight seconds stays a miss once the page is hidden', async () => {
  const { run, outcomes } = asked()
  await run(8500)
  hide(true)
  await run(1000)
  expect(outcomes()).toMatchObject([{ verdict: 'missed', reason: 'slow' }])
})

it('the way the player went before anyone watched does not hide a seek of hers', async () => {
  const other = filmingVideo()
  movesByItself(other.video)
  other.video.currentTime = 60
  await vi.advanceTimersByTimeAsync(10)
  const { starts, outcomes } = asked()
  starts.watch(other.video)
  await other.video.play()
  await other.run(3000)
  other.video.currentTime = 900
  expect(outcomes()).toMatchObject([
    { verdict: 'inconclusive', reason: 'sought' },
  ])
})

it.each(['another file', 'another start'])(
  'a way the player never went does not outlive %s',
  async (what) => {
    const { video, run, begin, starts, outcomes } = asked()
    movesByItself(video)
    if (what === 'another file') video.load()
    else {
      await video.play()
      await run(12_000)
      movesByItself(video)
      begin()
      starts.watch(video)
    }
    await video.play()
    await run(3000)
    video.currentTime = 900
    expect(outcomes().at(-1)).toMatchObject({ reason: 'sought' })
  },
)

it('keeps first decoder readiness across retries without inventing network timing', async () => {
  const { video, run, starts, outcomes } = asked()
  await run(250)
  video.dispatchEvent(new Event('loadeddata'))
  await run(100)
  starts.retry()
  starts.watch(video)
  video.dispatchEvent(new Event('loadeddata'))
  starts.left()
  expect(outcomes()[0]?.elapsed).toEqual({ decoderReady: 250, wait: 350 })
})

it('reports only the first visible response time of this video request', async () => {
  const { video, run, starts, outcomes } = asked()
  const at = performance.now()
  Object.defineProperty(video, 'currentSrc', {
    value: 'https://fixture.test/movie',
  })
  vi.spyOn(performance, 'getEntriesByName').mockReturnValue([
    { startTime: at - 100, responseStart: at + 10, initiatorType: 'video' },
    { startTime: at, responseStart: 0, initiatorType: 'video' },
    { startTime: at, responseStart: at + 60, initiatorType: 'video' },
  ] as PerformanceResourceTiming[])
  await run(150)
  video.dispatchEvent(new Event('progress'))
  starts.left()
  expect(outcomes()[0]?.elapsed).toEqual({ firstByte: 60, wait: 150 })
})

it.each([
  ['stable', 'passed', undefined],
  ['pause', 'inconclusive', 'paused'],
  ['seek', 'inconclusive', 'sought'],
  ['ended', 'inconclusive', 'ended'],
] as const)(
  'collects a late response once before %s',
  async (end, verdict, reason) => {
    const { video, run, starts, reports, outcomes } = asked()
    const at = performance.now()
    Object.defineProperty(video, 'currentSrc', {
      value: 'https://fixture.test/late',
    })
    const entries = vi
      .spyOn(performance, 'getEntriesByName')
      .mockReturnValue([])
    await run(150)
    video.dispatchEvent(new Event('progress'))
    video.dispatchEvent(new Event('loadeddata'))
    await video.play()
    await run(1000)
    entries.mockReturnValue([
      { startTime: at, responseStart: at + 60, initiatorType: 'video' },
    ] as PerformanceResourceTiming[])
    const before = reports.length
    if (end === 'stable') await run(10_000)
    if (end === 'pause') video.pause()
    if (end === 'seek') video.currentTime = 42
    if (end === 'ended') video.dispatchEvent(new Event('ended'))
    expect(vi.getTimerCount()).toBe(
      end === 'ended' ? 0 : end === 'stable' ? 2 : 1,
    )
    starts.left()
    expect(vi.getTimerCount()).toBe(0)
    expect(outcomes()).toMatchObject([{ verdict, elapsed: { firstByte: 60 } }])
    expect(outcomes()[0]?.reason).toBe(reason)
    expect(reports).toHaveLength(before + (end === 'ended' ? 1 : 2))
    const last = reports.at(-1)!
    const timeline = last.timeline!.entries
    const byte = timeline.find((e) => e.type === 'firstByte')!
    expect(byte.at).toBe(60)
    expect(byte.order).toBeGreaterThan(
      timeline.find((e) => e.type === 'conditions')!.order,
    )
    expect(
      'events' in last && last.events.filter((e) => e.type === 'firstByte'),
    ).toHaveLength(1)
  },
)

it.each(['error', 'retry', 'failure', 'leave'])(
  'keeps the response before any progress or metadata on %s',
  async (reason) => {
    const { video, run, starts, outcomes } = asked()
    const at = performance.now()
    Object.defineProperty(video, 'currentSrc', {
      value: 'https://fixture.test/refused',
    })
    const entries = vi
      .spyOn(performance, 'getEntriesByName')
      .mockReturnValue([
        { startTime: at, responseStart: at + 60, initiatorType: 'video' },
      ] as PerformanceResourceTiming[])
    await run(150)
    if (reason === 'error') {
      video.dispatchEvent(new Event('error'))
      entries.mockReturnValue([])
    }
    if (reason === 'retry') starts.retry()
    if (reason === 'failure') starts.fails('media')
    starts.left()
    expect(outcomes()[0]?.elapsed).toEqual({ firstByte: 60, wait: 150 })
  },
)

it('counts a retry before closing a slow start that was already playing', async () => {
  const { video, run, starts, outcomes } = asked()
  await run(8950)
  await video.play()
  await run(1050)
  starts.retry()
  expect(vi.getTimerCount()).toBe(0)
  starts.left()
  expect(outcomes()).toMatchObject([
    { verdict: 'missed', reason: 'slow', startMs: 9000, retries: 1 },
  ])
})

it('counts a continuous replacement without closing a slow start early', async () => {
  const { video, run, starts, outcomes } = asked()
  await run(8950)
  await video.play()
  await run(1050)
  starts.replace()
  const next = filmingVideo()
  starts.watch(next.video)
  await next.video.play()
  await next.run(10_000)
  expect(outcomes()).toMatchObject([
    { reason: 'slow', retries: 1, elapsed: { stable: 19_000 } },
  ])
})

it('observes ten steady seconds even after missing the eight second goal', async () => {
  const { video, run, starts, outcomes } = asked()
  await run(9000)
  await video.play()
  await run(12_000)
  const [result] = outcomes()
  expect(result).toMatchObject({ verdict: 'missed', reason: 'slow' })
  expect(result?.elapsed?.stable).toBe(result!.startMs! + 10_000)
  expectPendingSummary(starts)
})

it('keeps the explicit cache control when automation marks every run controlled', () => {
  const sent: StartReport[] = []
  const starts = playbackStarts(
    () => ({ id: 'test', mode: 'phone', sample: 'controlled', events: [] }),
    (report) => sent.push(report),
  )
  starts.begin({ trigger: 'play', sample: 'cold' })
  starts.left()
  expect(sent.map((report) => report.sample)).toEqual(['cold', 'cold'])
})

it('keeps observing the same play after a pass until exit', async () => {
  const { video, run, starts, reports, outcomes } = asked()
  starts.attempt('private-file', 'debrid')
  await video.play()
  await run(13_000)
  video.pause()
  video.dispatchEvent(new Event('seeking'))
  await video.play()
  video.dispatchEvent(new Event('waiting'))
  await run(1000)
  video.dispatchEvent(new Event('playing'))
  starts.left()
  const report = reports.at(-1)!
  expect(report.id).toBe(reports[0]!.id)
  expect(JSON.stringify(report)).not.toContain('private-file')
  const events = report.timeline!.entries
  expect(
    events
      .filter((e) =>
        [
          'requested',
          'effective',
          'pause',
          'seek',
          'stall',
          'recovered',
          'left',
        ].includes(e.type),
      )
      .map((e) => e.type),
  ).toEqual([
    'requested',
    'effective',
    'pause',
    'seek',
    'stall',
    'recovered',
    'left',
  ])
  expect(events.at(-1)).toMatchObject({ order: events.length, at: 14000 })
  expect(outcomes()).toMatchObject([{ verdict: 'passed' }])
})

it('keeps a parallel candidate distinct from the selected file and records late recovery', async () => {
  const { starts, video, reports, run } = asked()
  starts.attempt('one', 'debrid', 'relay')
  starts.candidate('two', 'torrent')
  await video.play()
  await run(13_000)
  video.dispatchEvent(new Event('waiting'))
  starts.replace()
  starts.attempt('two', 'torrent')
  const next = filmingVideo()
  starts.watch(next.video)
  await next.video.play()
  next.video.dispatchEvent(new Event('ended'))
  const events = reports.at(-1)!.timeline!.entries
  expect(events.filter((e) => 'file' in e)).toMatchObject([
    { type: 'requested', file: 1, route: 'debrid' },
    { type: 'candidate', file: 2, route: 'torrent' },
    { type: 'effective', file: 1, route: 'relay' },
    { type: 'requested', file: 2, route: 'torrent' },
    { type: 'effective', file: 2, route: 'torrent' },
  ])
  expect(events.filter((e) => e.type === 'switch')).toHaveLength(1)
  expect(events.slice(-2).map((e) => e.type)).toEqual(['recovered', 'ended'])
})

it.each([true, false])(
  'records a copy that takes over already moving when it enters (%s)',
  async (enters) => {
    const { starts, video, reports, run } = asked()
    starts.attempt('one', 'debrid')
    await video.play()
    await run(13_000)
    const next = filmingVideo()
    await next.video.play()
    if (enters) entersMoving(next.video)
    starts.replace()
    starts.attempt('two', 'link')
    starts.watch(next.video)
    await run(1000)
    starts.left()
    const events = reports.at(-1)!.timeline!.entries
    const used = events.filter((e) => ['switch', 'effective'].includes(e.type))
    expect(used).toMatchObject([
      { type: 'effective', file: 1 },
      // An element that still shows the last file says nothing of the next one.
      ...(enters
        ? [
            { type: 'switch', at: 13_000 },
            { type: 'effective', file: 2, route: 'link', at: 13_000 },
          ]
        : []),
    ])
  },
)

it('marks eviction, retains intent and ends a cancelled wait with the same code', () => {
  const { starts, reports } = asked()
  for (let i = 0; i < 220; i++) starts.candidate(i, 'link')
  starts.left()
  const entries = reports.at(-1)!.timeline!.entries
  expect(entries.length).toBeLessThanOrEqual(180)
  expect(entries.slice(0, 2)).toMatchObject([
    { type: 'started', order: 1 },
    { type: 'gap' },
  ])
  expect(entries.slice(-2)).toMatchObject([
    { type: 'cancelled' },
    { type: 'left' },
  ])
})

it.each(['leave', 'refused'])('closes the pending question on %s', (how) => {
  const { starts, reports, outcomes } = asked()
  starts.asks()
  if (how === 'leave') starts.left()
  else starts.fails('refused')
  starts.left()
  expect(outcomes()).toMatchObject([UNMEASURED])
  const types = reports.at(-1)?.timeline?.entries.map((event) => event.type)
  expect(types?.slice(2)).toEqual(
    how === 'leave' ? ['lost', 'cancelled', 'left'] : ['lost', 'failed'],
  )
})

it.each(['answers', 'leaves', 'refused'])(
  'a question left open goes on reporting, and nothing new, until she %s',
  async (how) => {
    const { starts, begin, reports, run } = asked()
    starts.asks()
    const last = reports.at(-1)
    for (let minute = 1; minute <= 10; minute++) {
      const before = reports.length
      await run(60_000)
      expect(reports.length).toBe(before + 1)
      expect(reports.at(-1)).toEqual(last)
    }
    if (how === 'answers') begin()
    else if (how === 'leaves') starts.left()
    else starts.fails('refused')
    await run(20_000)
    const sent = reports.length
    await run(180_000)
    expect(reports.length).toBe(sent)
  },
)

it('never moves a cache control into real plays when she answers', () => {
  const sent: StartReport[] = []
  const starts = playbackStarts(
    (sample) => ({ id: 'test', mode: 'phone', sample, events: [] }),
    (report) => sent.push(report),
  )
  starts.begin({ trigger: 'play', sample: 'cold' })
  starts.asks()
  starts.begin({ trigger: 'file-confirmed', sample: 'own-copy' })
  starts.left()
  expect(new Set(sent.map((r) => r.sample))).toEqual(new Set(['cold']))
})

it('samples through judgment, relaxes when safe and returns to seconds at risk and recovery', async () => {
  const { video, run, starts, reports } = asked({ bytes: false })
  let ahead = 30
  Object.defineProperty(video, 'buffered', {
    value: {
      length: 1,
      start: () => 0,
      end: () => video.currentTime + ahead,
    },
  })
  await video.play()
  await run(15000)
  ahead = 0
  await run(2000)
  video.dispatchEvent(new Event('waiting'))
  ahead = 30
  video.dispatchEvent(new Event('playing'))
  await run(7000)
  starts.left()
  const samples = reports
    .at(-1)!
    .timeline!.entries.filter((e) => e.type === 'conditions')
  expect(samples.map((e) => e.at)).toEqual([
    1000, 2000, 3000, 4000, 5000, 11000, 12000, 13000, 14000, 15000, 16000,
    17000, 18000, 19000, 20000, 21000, 22000,
  ])
  expect(samples[10]).toMatchObject({
    reserveMs: 0,
    bytesPerSecond: null,
    audioAdvancing: null,
    videoAdvancing: true,
  })
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['ended', 'left'])(
  'keeps a pending quiet summary exactly once before %s',
  async (end) => {
    const { video, run, starts, reports } = asked()
    Object.defineProperty(video, 'buffered', {
      value: { length: 1, start: () => 0, end: () => 100 },
    })
    await video.play()
    await run(16000)
    if (end === 'ended') video.dispatchEvent(new Event('ended'))
    starts.left()
    const entries = reports.at(-1)!.timeline!.entries
    expect(
      entries.filter((e) => e.type === 'conditions').map((e) => e.at),
    ).toEqual([1000, 2000, 3000, 4000, 5000, 15000])
    expect(entries.at(-1)?.type).toBe(end)
  },
)

it('bounds the lead-up, preserves stopped counters and never reads subtitle contents', async () => {
  const { video, film, run, reports, starts } = asked()
  Object.defineProperty(video, 'textTracks', {
    value: [
      {
        kind: 'subtitles',
        mode: 'hidden',
        label: 'private-label',
        cues: ['private-dialogue'],
      },
    ],
  })
  Object.defineProperty(video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => 1000 },
  })
  film.sound = film.picture = false
  await video.play()
  // A new risk each ten seconds: only a stop that lasts is summed up.
  for (let stop = 0; stop < 20; stop++) {
    await vi.advanceTimersByTimeAsync(9000)
    film.sound = film.picture = true
    await run(1000)
    film.sound = film.picture = false
  }
  await vi.advanceTimersByTimeAsync(10000)
  video.dispatchEvent(new Event('waiting'))
  starts.left()
  const entries = reports.at(-1)!.timeline!.entries
  expect(entries).toHaveLength(180)
  expect(entries[1]?.type).toBe('gap')
  expect(entries.slice(-3)).toMatchObject([
    {
      type: 'conditions',
      at: 210000,
      audioAdvancing: false,
      videoAdvancing: false,
      subtitles: true,
    },
    { type: 'stall' },
    { type: 'left' },
  ])
  expect(JSON.stringify(entries)).not.toContain('private-')
})

it('observes active reader throughput without borrowing it after a pause', async () => {
  const { video, run, starts, reports } = asked()
  const close = readBy(video, { rests: () => false, hold: () => {} })
  await video.play()
  const route = {}
  const stream = new TransformStream<Uint8Array, Uint8Array>()
  const reader = stream.readable.getReader()
  const writer = stream.writable.getWriter()
  for (let i = 0; i < 2; i++) {
    const reading = readFilm(video, route, reader)
    await run(1100)
    await writer.write(new Uint8Array(1100))
    await reading
  }
  await run(800)
  video.pause()
  await run(1000)
  starts.left()
  close()
  expect(
    reports
      .at(-1)
      ?.timeline?.entries.filter((e) => e.type === 'conditions')
      .slice(-2),
  ).toMatchObject([
    { at: 3000, bytesPerSecond: 1000 },
    { at: 4000, bytesPerSecond: null },
  ])
})

it('keeps the previous four seconds and samples a voice change without buffering', async () => {
  const { video, run, starts, reports } = asked()
  Object.defineProperty(video, 'buffered', {
    value: { length: 1, start: () => 0, end: () => 100 },
  })
  video.dataset.styledLanguage = 'private-ass'
  await video.play()
  await run(23000)
  starts.change()
  await run(6000)
  starts.left()
  const entries = reports.at(-1)!.timeline!.entries
  expect(
    entries.filter((e) => e.at >= 15000).map((e) => [e.type, e.at]),
  ).toEqual([
    ['conditions', 15000],
    ['conditions', 20000],
    ['conditions', 21000],
    ['conditions', 22000],
    ['conditions', 23000],
    ['change', 23000],
    ['conditions', 24000],
    ['conditions', 25000],
    ['conditions', 26000],
    ['conditions', 27000],
    ['conditions', 28000],
    ['left', 29000],
  ])
  expect(
    entries
      .filter((e) => e.type === 'conditions')
      .every((e) => e.subtitles === true),
  ).toBe(true)
  expect(JSON.stringify(entries)).not.toContain('private-ass')
})

it.each(['candidate', 'pickCancelled', 'stage'] as const)(
  'orders the buffered lead-up before %s even when risk comes later',
  async (event) => {
    const { video, run, starts, reports } = asked()
    let ahead = 30
    Object.defineProperty(video, 'buffered', {
      value: {
        length: 1,
        start: () => 0,
        end: () => video.currentTime + ahead,
      },
    })
    await video.play()
    await run(15500)
    if (event === 'candidate') starts.candidate('private', 'torrent')
    else if (event === 'stage') starts.stage('preparation')()
    else starts.decision(event)
    ahead = 0
    await run(500)
    starts.left()
    const entries = reports
      .at(-1)!
      .timeline!.entries.filter((e) => e.at >= 11000)
    expect(entries.map((e) => [e.type, e.at])).toEqual([
      ['conditions', 11000],
      ['conditions', 12000],
      ['conditions', 13000],
      ['conditions', 14000],
      ['conditions', 15000],
      [event, 15500],
      ['conditions', 16000],
      ['left', 16000],
    ])
    expect(entries.map((e) => e.order)).toEqual(
      entries.map((_, i) => entries[0]!.order + i),
    )
  },
)

it.each(['retry', 'replace', 'question', 'new element'] as const)(
  'keeps the quiet lead-up when detaching for %s',
  async (reason) => {
    const { video, run, starts, reports } = asked()
    Object.defineProperty(video, 'buffered', {
      value: { length: 1, start: () => 0, end: () => 100 },
    })
    await video.play()
    await run(15500)
    if (reason === 'retry') starts.retry()
    if (reason === 'replace') starts.replace()
    if (reason === 'question') starts.asks()
    if (reason === 'new element') {
      starts.watch(filmingVideo().video)
      starts.attempt('next', 'link')
    }
    await run(1000)
    starts.left()
    const entries = reports
      .at(-1)!
      .timeline!.entries.filter((e) => e.at >= 11000)
    const event =
      reason === 'new element'
        ? 'requested'
        : reason === 'question'
          ? 'question'
          : 'retry'
    expect(entries.slice(0, 6).map((e) => [e.type, e.at])).toEqual([
      ['conditions', 11000],
      ['conditions', 12000],
      ['conditions', 13000],
      ['conditions', 14000],
      ['conditions', 15000],
      [event, 15500],
    ])
    expect(
      entries.filter((e) => e.type === 'conditions' && e.at > 15500),
    ).toHaveLength(reason === 'new element' ? 1 : 0)
    expect(vi.getTimerCount()).toBe(0)
  },
)
