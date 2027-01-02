// @vitest-environment happy-dom
import { receiver } from '@filmes/finder/receiver'
import { expect, test } from 'vite-plus/test'
import { webPlayback } from '../../../test/web-playback'

function screen() {
  const video = document.createElement('video')
  let frame: VideoFrameRequestCallback | undefined
  video.requestVideoFrameCallback = (callback) => {
    frame = callback
    return 1
  }
  video.cancelVideoFrameCallback = () => {
    frame = undefined
  }
  let paused = true
  Object.defineProperty(video, 'paused', { get: () => paused })
  const fire = (event: string) => video.dispatchEvent(new Event(event))
  video.play = async () => {
    paused = false
    fire('playing')
  }
  video.pause = () => {
    paused = true
    fire('pause')
  }
  function present(seconds: number) {
    video.currentTime = seconds
    const due = frame
    frame = undefined
    due?.(0, {
      mediaTime: seconds,
      presentedFrames: 99,
    } as VideoFrameCallbackMetadata)
  }
  return { video, present, fire }
}

function remote(now: () => number) {
  const tv = receiver('fixture', now)
  tv.receive({
    type: 'opened',
    id: 'tv',
    remotes: [{ id: 'aabb', name: 'sender', connected: true }],
  })
  function start() {
    tv.receive({
      type: 'title',
      controller: 'aabb',
      chooser: 'fixture',
      film: 'tt9000101',
    })
    tv.known({ name: 'fixture' })
    return tv.left(true).act
  }
  function command(
    video: HTMLVideoElement,
    type: 'pause' | 'play' | 'seek' | 'source' | 'cancel',
    delay = () => {},
  ) {
    const [state] = tv.report({
      playing: !video.paused,
      duration: 600000,
      position: video.currentTime * 1000,
    })
    if (state?.type !== 'state') throw new Error('Missing receiver state')
    const { generation, sample } = state
    delay()
    const stamp = { generation, sample }
    if (type === 'seek')
      return tv.receive({ type, ...stamp, position: 4000 }).act
    if (type === 'source') return tv.receive({ type, ...stamp, value: 1 }).act
    return tv.receive({ type, ...stamp }).act
  }
  return { start, command }
}

function expectJourney(
  report: ReturnType<ReturnType<typeof webPlayback>['report']>,
) {
  expect(report).toMatchObject({
    version: 1,
    coverage: { requested: 6, observed: 6 },
    buffers: [{ start: { atMs: 90 }, end: { atMs: 140 }, durationMs: 50 }],
  })
  expect(
    report.actions.map((row) => [row.action, row.verdict, row.latencyMs]),
  ).toEqual([
    ['start', 'passed', 90],
    ['pause', 'passed', 8],
    ['seek', 'passed', 20],
    ['resume', 'passed', 40],
    ['switch', 'passed', 60],
    ['stop', 'passed', 7],
  ])
  expect(report.actions[0]).toMatchObject({
    ackMs: 10,
    observed: { atMs: 90, mediaMs: 0 },
  })
  expect(report.actions[0]?.observed).not.toHaveProperty('frameId')
  expect(report.actions[4]).toMatchObject({
    audio: 'original',
    ptBR: 'absent',
    errorMs: 40,
    observed: { frameId: 101 },
  })
}

function controller(
  device: Parameters<typeof webPlayback>[0],
  now: () => number,
) {
  const tv =
    device === 'chromecast' || device === 'tv-web' ? remote(now) : undefined
  function command(video: HTMLVideoElement, type: 'play' | 'pause' | 'cancel') {
    expect(tv?.command(video, type)?.do).toBe(tv ? type : undefined)
  }
  function seek(video: HTMLVideoElement) {
    const move = tv?.command(video, 'seek')
    expect(move?.do).toBe(tv ? 'seek' : undefined)
    return move?.do === 'seek' ? move.position / 1000 : 4
  }
  function source(video: HTMLVideoElement) {
    expect(tv?.command(video, 'source')).toEqual(
      tv ? { do: 'source', value: 1 } : undefined,
    )
  }
  return {
    command,
    seek,
    source,
    start: () => expect(tv?.start()?.do).toBe(tv ? 'start' : undefined),
  }
}

test.each(['desktop', 'mobile', 'tv-web', 'chromecast'] as const)(
  '%s plays original without PT-BR and preserves the switch position',
  async (device) => {
    let clock = 500
    const now = () => clock
    const lab = webPlayback(device, now)
    const tv = controller(device, now)
    const first = screen()
    const { video } = first
    const start = lab.intent('start', 0)
    clock += 10
    tv.start()
    start.accept(video, 'original')
    await video.play()
    clock += 80
    first.present(0)
    first.fire('waiting')
    clock += 20
    first.fire('waiting')
    clock += 30
    first.fire('playing')

    const pause = lab.intent('pause', 0)
    clock += 5
    tv.command(video, 'pause')
    pause.accept(video, 'original')
    clock += 3
    video.pause()
    const seek = lab.intent('seek', 4000)
    const position = tv.seek(video)
    seek.accept(video, 'original')
    video.currentTime = position
    clock += 20
    first.fire('seeked')

    const resume = lab.intent('resume', 4000)
    tv.command(video, 'play')
    resume.accept(video, 'original')
    await video.play()
    clock += 40
    first.present(4)
    const change = lab.intent('switch', video.currentTime * 1000)
    tv.source(video)
    const next = screen()
    change.accept(next.video, 'original', (ms) =>
      ms === 4040 ? 101 : undefined,
    )
    await next.video.play()
    first.present(6)
    clock += 60
    next.present(4.04)
    const stop = lab.intent('stop', 4040)
    tv.command(next.video, 'cancel')
    stop.accept(next.video, 'original')
    clock += 7
    next.fire('emptied')

    const report = lab.report()
    expect(report.device).toBe(device)
    expectJourney(report)
  },
)

test('a stale receiver command fails while accepted Play without a frame stays inconclusive', async () => {
  let clock = 0
  const now = () => clock
  const tv = remote(now)
  const lab = webPlayback('chromecast', now)
  const { video } = screen()
  const start = lab.intent('start', 0)
  expect(tv.start()?.do).toBe('start')
  start.accept(video, 'original')
  await video.play()
  const pause = lab.intent('pause', 0)
  if (
    !tv.command(video, 'pause', () => {
      clock += 11000
    })
  )
    pause.reject()
  const report = lab.report()
  expect(report.coverage.observed).toBe(0)
  expect(report.actions).toMatchObject([
    { verdict: 'inconclusive', reason: 'missing-observation', ackMs: 0 },
    { verdict: 'failed', reason: 'receiver-rejected' },
  ])
})

test('cancel, unavailable presentation, incompatible audio and incorrect recovery stay distinct', async () => {
  const lab = webPlayback('tv-web')
  const { video, present, fire } = screen()
  const open = lab.intent('start', 0)
  open.accept(video, 'original')
  await video.play()
  open.cancel()
  present(0)
  lab.intent('switch', 4000).accept(video, 'dub')
  lab.intent('switch', 4000).accept(video, 'original')
  present(3)
  lab.intent('resume', 3000).accept(video, 'original')
  fire('error')
  Object.defineProperty(video, 'requestVideoFrameCallback', {
    value: undefined,
  })
  lab.intent('resume', 3000).accept(video, 'original')
  expect(lab.report().actions).toMatchObject([
    { verdict: 'inconclusive', reason: 'cancelled' },
    { verdict: 'failed', reason: 'non-original-or-unknown' },
    { verdict: 'failed', reason: 'position', errorMs: -1000 },
    { verdict: 'failed', reason: 'media-error' },
    { verdict: 'unsupported', reason: 'no-frame-callback' },
  ])
})
