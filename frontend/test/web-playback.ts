// Offline lab (#5701). One clock shared by the driver and mock receiver.
// pnpm --filter frontend exec vp test run src/ui/tv-page/web-playback.test.ts
// Bind only the foreground element after dispatch. A frame callback witnesses
// compositor submission, never pixels, audible output or a physical panel.
type Device = 'desktop' | 'mobile' | 'tv-web' | 'chromecast'
type Action = 'start' | 'pause' | 'seek' | 'resume' | 'switch' | 'stop'
type Stamp = { atMs: number; mediaMs: number; frameId?: number }
type Result = {
  action: Action
  intent: Stamp
  audio?: 'original' | 'dub' | 'unknown'
  ptBR?: 'available' | 'absent'
  accepted?: Stamp
  ackMs?: number
  observed?: Stamp
  latencyMs?: number
  errorMs?: number
  verdict: 'passed' | 'failed' | 'inconclusive' | 'unsupported'
  reason: string
}

const expected = {
  start: 'frame',
  pause: 'pause',
  seek: 'seeked',
  resume: 'frame',
  switch: 'frame',
  stop: 'emptied',
} as const

export function webPlayback(device: Device, now = () => performance.now()) {
  const origin = now()
  const actions: Result[] = []
  const buffers: { start: Stamp; end?: Stamp; durationMs?: number }[] = []
  const stamp = (mediaMs: number): Stamp => ({ atMs: now() - origin, mediaMs })
  let disconnect = () => {}
  let foreground: HTMLVideoElement | undefined
  let close = () => {}

  function watchBuffer(video: HTMLVideoElement) {
    if (foreground === video) return
    disconnect()
    foreground = video
    const events = new AbortController()
    const options = { signal: events.signal }
    let waiting: Stamp | undefined
    video.addEventListener(
      'waiting',
      () => {
        if (waiting || video.paused || video.seeking) return
        waiting = stamp(video.currentTime * 1000)
        buffers.push({ start: waiting })
      },
      options,
    )
    video.addEventListener(
      'playing',
      () => {
        if (!waiting) return
        const end = stamp(video.currentTime * 1000)
        Object.assign(buffers.at(-1)!, {
          end,
          durationMs: end.atMs - waiting.atMs,
        })
        waiting = undefined
      },
      options,
    )
    disconnect = () => {
      events.abort()
      foreground = undefined
    }
  }

  function intent(action: Action, mediaMs: number) {
    close()
    if (action === 'switch' || action === 'stop') disconnect()
    const row: Result = {
      action,
      intent: stamp(mediaMs),
      verdict: 'inconclusive',
      reason: 'no-acceptance',
    }
    actions.push(row)
    const events = new AbortController()
    const { signal } = events
    let cancelFrame = () => {}
    close = () => {
      events.abort()
      cancelFrame()
    }
    function finish(verdict: Result['verdict'], reason: string) {
      if (signal.aborted) return
      row.verdict = verdict
      row.reason = reason
      events.abort()
      cancelFrame()
    }
    function observe(point: Stamp) {
      if (signal.aborted) return
      row.observed = point
      row.latencyMs = point.atMs - row.intent.atMs
      if (action === 'seek' || action === 'switch') {
        row.errorMs = point.mediaMs - mediaMs
        // One frame of the 25 fps synthetic fixture.
        if (Math.abs(row.errorMs) > 40) return finish('failed', 'position')
      }
      finish('passed', expected[action])
    }
    function accept(
      video: HTMLVideoElement,
      audio: NonNullable<Result['audio']>,
      frameId?: (mediaMs: number) => number | undefined,
    ) {
      if (signal.aborted || row.accepted) return
      row.audio = audio
      row.ptBR = Array.from(video.textTracks).some(
        (track) => track.language.toLowerCase() === 'pt-br',
      )
        ? 'available'
        : 'absent'
      row.accepted = stamp(video.currentTime * 1000)
      row.ackMs = row.accepted.atMs - row.intent.atMs
      row.reason = 'missing-observation'
      const event = expected[action]
      if (event === 'frame' && audio !== 'original')
        return finish('failed', 'non-original-or-unknown')
      if (action !== 'stop') watchBuffer(video)
      video.addEventListener('error', () => finish('failed', 'media-error'), {
        signal,
      })
      if (event !== 'frame') {
        video.addEventListener(
          event,
          () => observe(stamp(video.currentTime * 1000)),
          { signal },
        )
        return
      }
      if (!video.requestVideoFrameCallback)
        return finish('unsupported', 'no-frame-callback')
      const frame: VideoFrameRequestCallback = (_, metadata) => {
        if (signal.aborted) return
        if (video.paused || video.seeking) {
          handle = video.requestVideoFrameCallback(frame)
          return
        }
        // presentedFrames is a count, not a reference frame ID.
        const point = stamp(metadata.mediaTime * 1000)
        const id = frameId?.(point.mediaMs)
        if (id !== undefined) point.frameId = id
        observe(point)
      }
      let handle = video.requestVideoFrameCallback(frame)
      cancelFrame = () => video.cancelVideoFrameCallback(handle)
    }
    return {
      accept,
      reject: () => finish('failed', 'receiver-rejected'),
      cancel: () => finish('inconclusive', 'cancelled'),
    }
  }

  function report() {
    close()
    disconnect()
    return {
      version: 1,
      origin: 'journey-start',
      device,
      build: 'offline',
      endpoint:
        device === 'desktop' || device === 'mobile' ? 'local' : 'mock-receiver',
      source: 'synthetic',
      unit: 'ms',
      expected,
      toleranceMs: 40,
      coverage: {
        requested: actions.length,
        observed: actions.filter((row) => row.observed).length,
      },
      actions,
      buffers,
    }
  }
  return { intent, report }
}
