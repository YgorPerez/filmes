// Opt-in, one grant per run. Pass player and request to castTv. Nothing is
// published. All offsets start at the receiver's grant request. The existing
// firstFrame/failedAfter values remain durations from each individual open.
import { VideoPlayer, type Film } from '../src/ui/tv-page/player'

type Copy = {
  converted: boolean
  open: number
  metadata?: number
  seeking?: number
  seeked?: number
  canplay?: number
  playing?: number
  firstFrame?: number
  failedAfter?: number
  motion: number | null
  audio: number | null
}

const stages = ['receber', 'posicao', 'resolver', 'conversao'] as const

function receiverClock(now: () => number) {
  let origin: number | undefined
  return () => {
    const stamp = now()
    origin ??= stamp
    return Math.round(stamp - origin)
  }
}

function timedRequests(
  send: typeof fetch,
  elapsed: () => number,
  currentCopy: () => Copy | undefined,
) {
  const requests: { stage: (typeof stages)[number]; at: number; ms: number }[] =
    []
  const request: typeof fetch = async (url, options) => {
    const stage = stages.find((name) => url === '/api/tv/' + name)
    if (stage) {
      const at = elapsed()
      try {
        return await send(url, options)
      } finally {
        requests.push({ stage, at, ms: elapsed() - at })
      }
    }
    const current = currentCopy()
    if (
      url === '/api/tv/desfecho' &&
      current &&
      typeof options?.body === 'string'
    ) {
      const { firstFrame, failedAfter } = JSON.parse(
        options.body,
      ) as Partial<Copy>
      if (typeof firstFrame === 'number') current.firstFrame = firstFrame
      if (typeof failedAfter === 'number') current.failedAfter = failedAfter
    }
    return send(url, options)
  }
  return { request, requests }
}

function frameObserver(
  video: HTMLVideoElement,
  elapsed: () => number,
  currentCopy: () => Copy | undefined,
) {
  let frame: number | undefined
  let last: number | undefined
  video.addEventListener('seeking', () => {
    last = undefined
    const current = currentCopy()
    if (current) current.seeking ??= elapsed()
  })
  function watch(copy: Copy) {
    last = undefined
    const presented: VideoFrameRequestCallback = (_, { mediaTime }) => {
      if (currentCopy() !== copy) return
      if (video.paused || video.seeking) last = undefined
      else {
        if (last !== undefined && mediaTime > last) {
          copy.motion = elapsed()
          return
        }
        last = mediaTime
      }
      frame = video.requestVideoFrameCallback(presented)
    }
    frame = video.requestVideoFrameCallback?.(presented)
  }
  function cancel() {
    if (frame !== undefined) video.cancelVideoFrameCallback(frame)
    frame = undefined
  }
  return { watch, cancel }
}

function playbackObserver(
  elapsed: () => number,
  current: () => Copy | undefined,
) {
  let cancel = () => {}
  function observe(element: HTMLVideoElement, copy: () => Copy | undefined) {
    const observer = frameObserver(element, elapsed, copy)
    for (const [event, key] of [
      ['loadedmetadata', 'metadata'],
      ['seeked', 'seeked'],
      ['canplay', 'canplay'],
    ] as const) {
      element.addEventListener(event, () => {
        const active = copy()
        if (active) active[key] ??= elapsed()
      })
    }
    element.addEventListener('playing', () => {
      const active = copy()
      if (!active || active !== current() || active.playing !== undefined)
        return
      active.playing = elapsed()
      observer.watch(active)
      cancel = observer.cancel
    })
  }
  return { observe, stop: () => cancel() }
}

export function receiverTiming(
  video: HTMLVideoElement,
  line: HTMLElement,
  send: typeof fetch,
  now = () => performance.now(),
) {
  const elapsed = receiverClock(now)
  const copies: Copy[] = []
  let current: Copy | undefined
  const { observe, stop } = playbackObserver(elapsed, () => current)
  const opened = (converted: boolean): Copy => ({
    converted,
    open: elapsed(),
    motion: null,
    audio: null,
  })
  let foreground = video
  observe(video, () => (foreground === video ? current : undefined))
  let pending: { element: HTMLVideoElement; copy: Copy } | undefined
  function probe(element: HTMLVideoElement) {
    const copy = opened(false)
    pending = { element, copy }
    observe(element, () => (foreground === element ? current : copy))
  }
  class TimedPlayer extends VideoPlayer {
    override open(url: string, at: number, film?: Film) {
      stop()
      current = opened(!!film)
      copies.push(current)
      return super.open(url, at, film)
    }
    override promote(prepared: VideoPlayer) {
      super.promote(prepared)
      if (!pending) throw new Error('Missing probe timing')
      foreground = pending.element
      current = pending.copy
      copies.push(current)
    }
    override close() {
      current = undefined
      stop()
      super.close()
    }
  }
  const player = new TimedPlayer(video, line)
  return {
    player,
    probe,
    ...timedRequests(send, elapsed, () => current),
    copies,
    // Only an independent output witness can say this. HTMLMediaElement
    // playing, track selection and decoded bytes cannot establish audibility.
    audio() {
      if (current?.playing !== undefined) current.audio ??= elapsed()
    },
  }
}
