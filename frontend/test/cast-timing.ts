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

export function receiverTiming(
  video: HTMLVideoElement,
  line: HTMLElement,
  send: typeof fetch,
  now = () => performance.now(),
) {
  let origin: number | undefined
  const elapsed = () => {
    const stamp = now()
    origin ??= stamp
    return Math.round(stamp - origin)
  }
  const copies: Copy[] = []
  const requests: { stage: (typeof stages)[number]; at: number; ms: number }[] =
    []
  let current: Copy | undefined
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

  let frame: number | undefined
  let last: number | undefined
  video.addEventListener('seeking', () => {
    last = undefined
    if (current) current.seeking ??= elapsed()
  })
  function watch(copy: Copy) {
    last = undefined
    const presented: VideoFrameRequestCallback = (_, { mediaTime }) => {
      if (current !== copy) return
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
  function clear() {
    current = undefined
    if (frame !== undefined) video.cancelVideoFrameCallback(frame)
    frame = undefined
  }
  class TimedPlayer extends VideoPlayer {
    override open(url: string, at: number, film?: Film) {
      clear()
      current = {
        converted: !!film,
        open: elapsed(),
        motion: null,
        audio: null,
      }
      copies.push(current)
      return super.open(url, at, film)
    }
    override close() {
      clear()
      super.close()
    }
  }
  const player = new TimedPlayer(video, line)
  video.addEventListener('loadedmetadata', () => {
    if (current) current.metadata ??= elapsed()
  })
  video.addEventListener('seeked', () => {
    if (current) current.seeked ??= elapsed()
  })
  video.addEventListener('canplay', () => {
    if (current) current.canplay ??= elapsed()
  })
  video.addEventListener('playing', () => {
    if (!current || current.playing !== undefined) return
    current.playing = elapsed()
    watch(current)
  })
  return {
    player,
    request,
    requests,
    copies,
    // Only an independent output witness can say this. HTMLMediaElement
    // playing, track selection and decoded bytes cannot establish audibility.
    audio() {
      if (current?.playing !== undefined) current.audio ??= elapsed()
    },
  }
}
