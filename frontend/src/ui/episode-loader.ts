import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import {
  askSegment,
  forgetSegments,
  playlistReading,
  readBy,
  type Playlist,
} from '@filmes/finder/media-reading'
import { spares, type LostReason } from '@filmes/finder/web-player'
import type { HlsJsAdapter } from '@videojs/react/media/hlsjs-video'
import type { Source } from '@filmes/finder/web-player'

type Engine = NonNullable<HlsJsAdapter['engine']>
type Prepare = NonNullable<Source['prepareEpisode']>
type Grant = NonNullable<Awaited<ReturnType<Prepare>>>

// Install before loadSource. Only the first master races. All subsequent
// playlists, retries and fragments use the original hls.js loader.
export function raceEpisode(
  engine: Engine,
  prepare: Prepare,
  accept: (grant: Grant) => void,
) {
  const attached = new AbortController()
  const { loader: Loader } = engine.config
  class Master extends Loader {
    override load(...args: Parameters<InstanceType<typeof Loader>['load']>) {
      engine.config.loader = Loader
      const [context, config, callbacks] = args
      const cancel = () => attached.abort()
      super.load(context, config, {
        ...callbacks,
        onSuccess(...data) {
          cancel()
          callbacks.onSuccess(...data)
        },
        onError(...data) {
          cancel()
          callbacks.onError(...data)
        },
        onTimeout(...data) {
          cancel()
          callbacks.onTimeout(...data)
        },
        onAbort: cancel,
      })
      void prepare(attached.signal).then((grant) => {
        if (!grant || attached.signal.aborted) return
        if (!this.context) return cancel()
        if (
          grant.height === 2160 &&
          !MediaSource.isTypeSupported(
            'video/mp4; codecs="avc1.42c034,mp4a.40.2"',
          )
        )
          return cancel()
        const stats = this.stats
        super.destroy()
        stats.aborted = false
        stats.loading.first = performance.now()
        stats.loading.end = stats.loading.first
        stats.loaded = grant.manifest.length
        stats.total = stats.loaded
        accept(grant)
        callbacks.onSuccess(
          { url: grant.url, data: grant.manifest },
          stats,
          context,
          null,
        )
      })
    }
  }
  engine.config.loader = Master
  return () => {
    if (engine.config.loader === Master) engine.config.loader = Loader
    attached.abort()
  }
}

/** A segment of the film the Motor makes, or of one of its audio tracks. */
const MOTOR_SEGMENT = /\/hlsv2\/[^/]+\/(a\d+)?seg\d+\.ts$/

/** Tells the Motor, in each segment `media` asks it for, when the film can
 * spare the network (#5977). Without that word the Motor holds what else reads
 * the file, such as its subtitles, while a segment is awaited. */
export function tellSpareNetwork(media: HlsJsAdapter) {
  const tell = () => {
    const { engine } = media
    if (!engine) return
    engine.config.xhrSetup = (xhr, url) => {
      const video = engine.media
      if (
        MOTOR_SEGMENT.test(url) &&
        video instanceof HTMLVideoElement &&
        spares(video)
      )
        xhr.open('GET', url + '?spare=1', true)
    }
  }
  tell()
  media.addEventListener('loadstart', tell)
  return () => media.removeEventListener('loadstart', tell)
}

type Load = Parameters<InstanceType<Engine['config']['loader']>['load']>
type Retry = NonNullable<
  Engine['config']['fragLoadPolicy']['default']['errorRetry']
>
type ShouldRetry = Parameters<NonNullable<Retry['shouldRetry']>>

/** The Motor sends a segment only once it is whole, and works on one for 120 s
 * at most, or 240 s with the encoder of the graphics card. Then it says that it
 * gave up. A page that waits longer than that waits for a Motor that hangs. */
const MOTOR_SEGMENT_MS = 250_000

/** How long the same place is asked for again once hls.js gave up, and how long
 * between two of its rounds, which take 31 s each of their own (#6022). */
const AGAIN_MS = 120_000
const AGAIN_GAP_MS = 2000

/** Why hls.js got no more of the film, by the status the Motor answered. */
const LOST: Record<number, LostReason> = {
  0: 'motor_gone',
  404: 'session_gone',
  502: 'source_failed',
  504: 'segment_timeout',
}
/** With these the Motor still works, and its source may come back. */
const MAY_COME_BACK = new Set<LostReason>(['source_failed', 'segment_timeout'])

/** What the player hears of the segments that do not come. */
export type SegmentOwner = {
  /** Whether no other file may take the place of this one. */
  only: () => boolean
  /** The same place is asked for again, or its segment came after that. */
  again: (on: boolean) => void
  /** Nothing more comes, and why. The film breaks once it plays what it has.
   * `goOn` asks for the same place again, when the source may come back. */
  lost: (reason: LostReason, status?: number, goOn?: () => void) => void
}

/** Waits for each segment the Motor makes until the Motor itself gives up, so a
 * link slower than the film does not end it (#6022). When hls.js gives up on a
 * film with no other file, asks for the same place for `AGAIN_MS` more. */
export function guardSegments(engine: Engine, owner: SegmentOwner) {
  const { config } = engine
  const { loader: Usual, fragLoadPolicy: usualPolicy } = config
  let release: (() => void) | undefined
  let failing: number | undefined
  let over = false
  /** The Motor had all the time it has for the segment that just failed. */
  let spent = false
  const film = () =>
    engine.media instanceof HTMLVideoElement ? engine.media : undefined
  /** Does it once the film has nothing left to play. */
  const whenDry = (video: HTMLVideoElement, act: () => void) => {
    if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
      act()
      return () => {}
    }
    video.addEventListener('waiting', act, { once: true })
    return () => video.removeEventListener('waiting', act)
  }
  const came = () => {
    if (failing === undefined) return
    failing = undefined
    release?.()
    release = undefined
    owner.again(false)
  }

  class Guarded extends Usual {
    private leave?: () => void
    override load(...[context, options, callbacks]: Load) {
      const { frag } = context as Load[0] & { frag?: { type: string } }
      const video = frag && frag.type !== 'subtitle' && film()
      if (!video) return super.load(context, options, callbacks)
      const done = askSegment(video, frag.type)
      this.leave = done
      super.load(
        context,
        {
          ...options,
          loadPolicy: {
            ...options.loadPolicy,
            maxTimeToFirstByteMs: 0,
            maxLoadTimeMs: MOTOR_SEGMENT_MS,
          },
        },
        {
          ...callbacks,
          onSuccess: (...data) => {
            done?.()
            if (frag.type === 'main') came()
            callbacks.onSuccess(...data)
          },
          // It stays asked: hls.js asks again, or gives up (`onFatal`).
          onError: (...data) => {
            this.leave = undefined
            spent = data[0].code === 504
            callbacks.onError(...data)
            spent = false
          },
          onTimeout: (...data) => {
            this.leave = undefined
            spent = true
            callbacks.onTimeout(...data)
            spent = false
          },
        },
      )
    }
    override abort() {
      this.leave?.()
      super.abort()
    }
    override destroy() {
      this.leave?.()
      super.destroy()
    }
  }
  config.loader = Guarded
  const unlessSpent = (retry: Retry | null) =>
    retry && {
      ...retry,
      shouldRetry: (...[, , , , usual]: ShouldRetry) => !spent && usual,
    }
  const { errorRetry, timeoutRetry } = usualPolicy.default
  // A subtitle goes by the same policy, and keeps its usual tries.
  config.fragLoadPolicy = {
    default: {
      ...usualPolicy.default,
      timeoutRetry: unlessSpent(timeoutRetry),
      errorRetry: unlessSpent(errorRetry),
    },
  }
  const failed = 'hlsError' as Extract<
    Parameters<typeof engine.on>[0],
    'hlsError'
  >
  const onFatal = (
    _: typeof failed,
    data: {
      fatal: boolean
      details: string
      frag?: unknown
      response?: { code?: number }
    },
  ) => {
    const video = film()
    // The opening and its playlists have a limit of their own.
    if (!data.fatal || !data.frag || !video?.readyState) return
    release?.()
    const status = data.response?.code
    const reason =
      status === undefined
        ? data.details === 'fragLoadTimeOut'
          ? 'motor_silent'
          : 'unreadable'
        : (LOST[status] ?? 'refused')
    const now = performance.now()
    if (
      MAY_COME_BACK.has(reason) &&
      owner.only() &&
      now - (failing ?? now) < AGAIN_MS
    ) {
      failing ??= now
      const unsaid = whenDry(video, () => owner.again(true))
      const timer = window.setTimeout(
        () => engine.startLoad(video.currentTime),
        AGAIN_GAP_MS,
      )
      release = () => {
        window.clearTimeout(timer)
        unsaid()
      }
      return
    }
    forgetSegments(video)
    const goOn = () => {
      if (over) return
      askSegment(video, 'main')
      failing = performance.now()
      owner.again(true)
      engine.startLoad(video.currentTime)
    }
    owner.lost(
      reason,
      status || undefined,
      MAY_COME_BACK.has(reason) && failing === undefined ? goOn : undefined,
    )
    release = whenDry(video, () => video.dispatchEvent(new Event('error')))
  }
  engine.on(failed, onFatal)
  return () => {
    over = true
    release?.()
    engine.off(failed, onFatal)
    if (config.loader === Guarded) config.loader = Usual
    config.fragLoadPolicy = usualPolicy
  }
}

/** `guardSegments` for the engine Video.js makes as it loads the playlist. */
export function guardPlaylist(media: HlsJsAdapter, owner: SegmentOwner) {
  let guarded: Engine | undefined
  let release: (() => void) | undefined
  const guard = () => {
    const { engine } = media
    if (!engine || engine === guarded) return
    release?.()
    guarded = engine
    release = guardSegments(engine, owner)
  }
  guard()
  media.addEventListener('loadstart', guard)
  return () => {
    media.removeEventListener('loadstart', guard)
    release?.()
  }
}

type Attach = (video: HTMLVideoElement | null) => (() => void) | undefined

function bindPlaylist(video: HTMLVideoElement, reader: RefObject<Playlist>) {
  const over = readBy(
    video,
    playlistReading(video, () => reader.current),
  )
  let detach: ReturnType<Attach>
  let mounted = true
  return {
    connect(owner: Attach) {
      if (!mounted) return
      detach?.()
      detach = owner(video)
    },
    close() {
      mounted = false
      // The final checkpoint still needs the playlist's duration.
      detach?.()
      over()
    },
  }
}

// Video.js composes the element and adapter refs. Replacing either one
// releases the reader before the preview can hand off its pending request.
export function usePlaylistRef(reader: RefObject<Playlist>, attach: Attach) {
  const [binding, setBinding] = useState<ReturnType<
    typeof bindPlaylist
  > | null>(null)
  useLayoutEffect(() => {
    binding?.connect(attach)
  }, [binding, attach])
  return useCallback(
    (video: HTMLVideoElement | null) => {
      if (!video) return
      const current = bindPlaylist(video, reader)
      setBinding(current)
      return () => {
        current.close()
        setBinding(null)
      }
    },
    [reader],
  )
}
