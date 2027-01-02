import { useCallback, useLayoutEffect, useState, type RefObject } from 'react'
import {
  fragmentLoading,
  heldTo,
  askSegment,
  forgetSegments,
  playlistReading,
  readBy,
  type Playlist,
} from '@filmes/finder/media-reading'
import { spares, type LostReason } from '@filmes/finder/web-player'
import {
  setUnheard,
  unheardOn,
  voicePlayback,
  type VoicePlayback,
} from '@filmes/finder/unheard-voices'
import type { HlsJsAdapter } from '@videojs/react/media/hlsjs-video'
import type { Source } from '@filmes/finder/web-player'

type Engine = NonNullable<HlsJsAdapter['engine']>
type Prepare = NonNullable<Source['prepareEpisode']>
type Grant = NonNullable<Awaited<ReturnType<Prepare>>>

const opens4k = () =>
  MediaSource.isTypeSupported('video/mp4; codecs="avc1.42c034,mp4a.40.2"')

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
        if (grant.height === 2160 && !opens4k()) return cancel()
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

/** The Motor sends a segment only once it is whole, and works on one for 120 s
 * at most, or 240 s with the encoder of the graphics card. Then it says that it
 * gave up. A page that waits longer than that waits for a Motor that hangs. */
const MOTOR_SEGMENT_MS = 250_000

const untilMotorGivesUp = (options: Load[1]): Load[1] => ({
  ...options,
  loadPolicy: {
    ...options.loadPolicy,
    maxTimeToFirstByteMs: 0,
    maxLoadTimeMs: MOTOR_SEGMENT_MS,
  },
})

/** How long the same place is asked for again, and how long before the `turn`th
 * request: 2, 4 and then 8 s, so the source is not asked more often than
 * hls.js alone would (#6022). */
const AGAIN_MS = 120_000
const againGap = (turn: number) => Math.min(8000, 2000 * 2 ** turn)

/** How long a browser has to begin to play what it holds. */
const DECODES_MS = 10_000

/** The Motor starts its engine again a second after it ends, or a few after one
 * that ends again (`engine.go`). For how long the page asks whether it is back,
 * and how often. A pending playlist shares the same deadline. */
const ENGINE_BACK_MS = 15_000
const ENGINE_ASK_MS = 1000

/** Why hls.js got no more of the film, by the status the Motor answered. */
const LOST: Record<number, LostReason> = {
  0: 'motor_gone',
  404: 'session_gone',
  // Of the voice, whatever the segment (#6109).
  415: 'no_decoder',
  // The Motor keeps the segment, and gives it once the disk takes it (#6047).
  500: 'not_written',
  502: 'source_failed',
  504: 'segment_timeout',
}
/** The Motor's own gate answers in JSON when the engine behind it is down
 * (`gate.go`): 502 to the request under way as it ends, and 503 until it starts
 * again. The engine says in plain text that its source failed. */
const engineDown = (status: number, type: string | null) =>
  (status === 502 || status === 503) && /json/.test(type ?? '')
const typeOf = (request: unknown) =>
  request instanceof XMLHttpRequest
    ? request.getResponseHeader('content-type')
    : null
/** What hls.js says of a request it gave up. */
type Failed = {
  fatal: boolean
  details: string
  frag?: { type: string; url?: string }
  response?: { code?: number }
  networkDetails?: unknown
}
function reasonOf({ details, response, networkDetails }: Failed): LostReason {
  const status = response?.code
  if (status === undefined)
    return details === 'fragLoadTimeOut' ? 'motor_silent' : 'unreadable'
  if (engineDown(status, typeOf(networkDetails))) return 'motor_gone'
  return LOST[status] ?? 'refused'
}
/** The Motor has no decoder for the voice of this segment (#6109). */
const hasNoDecoder = ({ frag, response }: Failed) =>
  frag?.type === 'audio' && response?.code === 415
/** Whether the next engine can go on with this play (#6093): asked for the same
 * playlist, it opens the file again under the same addresses. An episode in
 * several qualities (`episode.go`) reads the engine that ended, and is over. */
const engineMayReturn = (reason: LostReason, { frag, response }: Failed) =>
  (reason === 'session_gone' ||
    // With no answer at all, the Motor itself closed.
    (reason === 'motor_gone' && Boolean(response?.code))) &&
  /\/hlsv2\//.test(frag?.url ?? '')
/** With these the Motor still works, and what failed may come back. */
const MAY_COME_BACK = new Set<LostReason>([
  'source_failed',
  'segment_timeout',
  'not_written',
])

/** What the player hears of the segments that do not come. */
export type SegmentOwner = {
  /** Whether no other file may take the place of this one. */
  only: () => boolean
  /** Whether this file broke for too long to be asked for again. */
  hadItsTime: () => boolean
  /** The same place is asked for again, and why, or a segment of the film
   * came. */
  again: (on: boolean, reason?: LostReason) => void
  /** Nothing more comes, and why. The film breaks once it plays what it has.
   * `goOn` asks for the same place again, when the source may come back. */
  lost: (reason: LostReason, status?: number, goOn?: () => void) => void
  /** Where the film goes on from, in seconds. */
  startsAt: () => number
}

/** Waits for each segment the Motor makes until the Motor itself gives up, so a
 * link slower than the film does not end it (#6022). One that fails is not
 * asked for again by hls.js, whose tries would each last as long: with no other
 * file, this asks for the same place for `AGAIN_MS` more. */
export function guardSegments(engine: Engine, owner: SegmentOwner) {
  const { config } = engine
  const { loader: Usual, fragLoadPolicy: usualPolicy } = config
  let release: (() => void) | undefined
  /** The segments of this `kind` fail: since when, how many times, and how long
   * the film has stood still for them. */
  let failing:
    | {
        kind: string
        began: number
        turn: number
        waited: number
        /** Counted until here, and whether it stands still since. */
        counted: number
        stands: boolean
        /** Since when the engine of the Motor is gone. */
        gone?: number
      }
    | undefined
  let over = false
  /** The last request to fail was for the film, once it had opened. */
  let filmFailed = false
  /** The player knows that the disk refuses the opening (#6047). */
  let diskTold = false
  const film = () =>
    engine.media instanceof HTMLVideoElement ? engine.media : undefined
  const holdsPlace = (video: HTMLVideoElement) =>
    heldTo(video) / 1000 - video.currentTime > 1
  const canPlay = (video: HTMLVideoElement) =>
    video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
  /** Whether the film still has something to play. As it opens, and after a
   * seek, it may hold what it has yet to decode. What does not play in
   * `DECODES_MS` is too short to. */
  const inHand = (video: HTMLVideoElement) =>
    canPlay(video) || (holdsPlace(video) && (failing?.waited ?? 0) < DECODES_MS)
  /** Does it once the film has nothing left to play. */
  const whenDry = (video: HTMLVideoElement, act: () => void) => {
    if (!inHand(video)) {
      act()
      return () => {}
    }
    const look = () => {
      count()
      if (inHand(video)) return
      stop()
      act()
    }
    // No event tells that what it holds is too short to play.
    const timer = window.setInterval(look, 1000)
    video.addEventListener('waiting', look)
    const stop = () => {
      window.clearInterval(timer)
      video.removeEventListener('waiting', look)
    }
    return stop
  }
  const fails = (kind: string) => {
    const now = performance.now()
    return {
      kind,
      began: now,
      turn: 0,
      waited: 0,
      counted: now,
      stands: false,
    }
  }
  /** Counts the time the film stood still. A pause is not a wait. */
  const count = () => {
    const video = film()
    if (!failing || !video) return
    const now = performance.now()
    if (failing.stands) failing.waited += now - failing.counted
    failing.counted = now
    failing.stands = !video.paused && !canPlay(video)
  }
  const counts = (video: HTMLVideoElement) => {
    const moments = ['play', 'pause', 'playing', 'waiting', 'seeking']
    count()
    for (const moment of moments) video.addEventListener(moment, count)
    return () => {
      for (const moment of moments) video.removeEventListener(moment, count)
    }
  }
  /** Asks for the same place again after a while, or as she plays the film: a
   * paused one is asked for only then, once it was for long enough. */
  const askAgain = (
    video: HTMLVideoElement,
    now: NonNullable<typeof failing>,
  ) => {
    const ask = () => {
      stop()
      engine.startLoad(video.currentTime)
    }
    const rests = video.paused && performance.now() - now.began >= AGAIN_MS
    const timer = rests
      ? undefined
      : window.setTimeout(ask, againGap(now.turn++))
    video.addEventListener('play', ask)
    const stop = () => {
      window.clearTimeout(timer)
      video.removeEventListener('play', ask)
    }
    return stop
  }
  /** Asks the Motor for the playlist again until its engine is back, and then
   * for the place where the film is by then. `ends` hears that it is not. One
   * that is back and fails `again` is not asked at once: it may do so at each
   * request. */
  const awaitEngine = (
    video: HTMLVideoElement,
    gone: number,
    again: boolean,
    ends: (status?: number) => void,
  ) => {
    const left = new AbortController()
    let timer: number
    const deadline = gone + ENGINE_BACK_MS
    const expire = () => {
      left.abort()
      window.clearTimeout(timer)
      ends()
    }
    const limit = window.setTimeout(expire, deadline - performance.now())
    const ask = async () => {
      if (performance.now() >= deadline) return expire()
      // No answer is the Motor closed, or this wait over: `left` tells which.
      const answer = await fetch(engine.url!, {
        cache: 'no-store',
        signal: left.signal,
      }).catch(() => undefined)
      if (left.signal.aborted) return
      if (performance.now() >= deadline) return expire()
      if (answer?.ok) {
        window.clearTimeout(limit)
        return engine.startLoad(video.currentTime)
      }
      const type = answer?.headers.get('content-type') ?? null
      if (answer && !engineDown(answer.status, type)) return ends(answer.status)
      timer = window.setTimeout(() => void ask(), ENGINE_ASK_MS)
    }
    if (again) timer = window.setTimeout(() => void ask(), ENGINE_ASK_MS)
    else void ask()
    return () => {
      left.abort()
      window.clearTimeout(limit)
      window.clearTimeout(timer)
    }
  }
  /** Another place she goes to is asked for at once, with a time of its own. */
  const elsewhere = (video: HTMLVideoElement) => {
    const goes = () => {
      if (holdsPlace(video)) return
      release?.()
      release = undefined
      failing = undefined
      engine.startLoad(video.currentTime)
    }
    video.addEventListener('seeking', goes)
    return () => video.removeEventListener('seeking', goes)
  }
  /** The last voice of which a segment came. What opens its segments has no
   * sound, and the Motor may give it for a voice that does not play. */
  const playback: VoicePlayback = {}
  // hls.js reports the very fragment passed to load. A later pick or a new
  // playlist may already own the same element when its error arrives.
  let audioRequest:
    | { frag: object; track: number; video: HTMLVideoElement }
    | undefined
  let attached: HTMLVideoElement | undefined
  const sounds = (track: number | undefined) => {
    if (track === undefined || over || track !== engine.audioTrack) return
    playback.sounded = track
    if (playback.pending?.id !== String(track)) return
    const { save } = playback.pending
    playback.pending = undefined
    save()
  }
  const came = (kind: string, track: number | undefined) => {
    diskTold = false
    sounds(track)
    if (failing?.kind === kind) {
      failing = undefined
      release?.()
      release = undefined
    } else if (kind !== 'main') return
    owner.again(false)
  }

  /** What fails here is not the film. */
  const besideFilm = (callbacks: Load[2]): Load[2] => ({
    ...callbacks,
    onError: (...data) => {
      filmFailed = false
      callbacks.onError(...data)
    },
    onTimeout: (...data) => {
      filmFailed = false
      callbacks.onTimeout(...data)
    },
  })

  class Guarded extends Usual {
    private leave?: () => void
    override load(...[context, options, callbacks]: Load) {
      const { frag } = context as Load[0] & {
        frag?: { type: string; sn: number | 'initSegment' }
      }
      const video = film()
      if (!frag || frag.type === 'subtitle' || !video) {
        return super.load(context, options, besideFilm(callbacks))
      }
      filmFailed = false
      if (frag.type === 'audio' && attached !== video) {
        attached = video
        voicePlayback.set(video, playback)
      }
      const request =
        frag.type === 'audio'
          ? { frag, track: engine.audioTrack, video }
          : undefined
      if (request) audioRequest = request
      const stale = () =>
        over ||
        video !== film() ||
        (request &&
          (request !== audioRequest || request.track !== engine.audioTrack))
      fragmentLoading(video, frag)
      const done = askSegment(video, frag.type)
      this.leave = done
      super.load(context, untilMotorGivesUp(options), {
        ...callbacks,
        onSuccess: (...data) => {
          done?.()
          if (!stale())
            came(
              frag.type,
              frag.sn === 'initSegment' ? undefined : request?.track,
            )
          callbacks.onSuccess(...data)
        },
        // It stays asked, until `onFatal` says what comes next. hls.js only
        // decides after this returns, so the mark holds until the next one.
        onError: (...data) => {
          this.leave = undefined
          if (request && data[0].code === 415 && stale()) {
            done?.()
            return callbacks.onAbort?.(data[3], data[1], data[2])
          }
          filmFailed = video.readyState > 0
          // hls.js asks for an opening again by itself, and says nothing.
          if (!filmFailed && !diskTold && data[0].code === 500) {
            diskTold = true
            owner.again(true, 'not_written')
          }
          callbacks.onError(...data)
        },
        onTimeout: (...data) => {
          this.leave = undefined
          filmFailed = video.readyState > 0
          callbacks.onTimeout(...data)
        },
      })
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
  // Not `shouldRetry`: with a single quality, hls.js asks again up to this
  // number whatever that one says.
  const unlessFilm = (retry: Retry | null) =>
    retry && {
      ...retry,
      get maxNumRetry() {
        return filmFailed ? 0 : retry.maxNumRetry
      },
    }
  const { errorRetry, timeoutRetry } = usualPolicy.default
  // A subtitle, and the opening, go by the same policy and keep their tries.
  config.fragLoadPolicy = {
    default: {
      ...usualPolicy.default,
      timeoutRetry: unlessFilm(timeoutRetry),
      errorRetry: unlessFilm(errorRetry),
    },
  }
  const failed = 'hlsError' as Extract<
    Parameters<typeof engine.on>[0],
    'hlsError'
  >
  /** Whether it is of a voice that is no longer the one asked for. */
  const leftVoice = (video: HTMLVideoElement, data: Failed) =>
    hasNoDecoder(data) &&
    (audioRequest?.frag !== data.frag ||
      audioRequest?.video !== video ||
      audioRequest.track !== engine.audioTrack)
  /** hls.js had its tries, and nothing else tells the player. */
  const neverOpens = (video: HTMLVideoElement, data: Failed) => {
    owner.lost(reasonOf(data), data.response?.code || undefined)
    video.dispatchEvent(new Event('error'))
  }
  const onFatal = (_: typeof failed, data: Failed) => {
    const video = film()
    if (over || !data.fatal || !data.frag || !video) return
    if (leftVoice(video, data)) return
    if (!video.readyState) return neverOpens(video, data)
    if (hasNoDecoder(data) && turnsBack(video)) return
    breaks(video, data.frag.type, data)
  }
  /** What she turned to does not play here, and the list did not say so: the
   * voice before it, if one sounded, goes on (#6109). */
  const turnsBack = (video: HTMLVideoElement) => {
    const { sounded } = playback
    if (sounded === undefined || sounded === engine.audioTrack) return false
    setUnheard(video, [...unheardOn(video), String(engine.audioTrack)])
    playback.pending = undefined
    engine.audioTrack = sounded
    engine.startLoad(video.currentTime)
    return true
  }
  /** Waits for an engine of the Motor that may return: another file would meet
   * the same Motor. False when there is none to wait for, or not any longer. */
  const holdsForEngine = (
    video: HTMLVideoElement,
    now: NonNullable<typeof failing>,
    reason: LostReason,
    data: Failed,
  ) => {
    const status = data.response?.code
    const before = now.gone
    now.gone = engineMayReturn(reason, data)
      ? (before ?? performance.now())
      : undefined
    if (
      now.gone === undefined ||
      performance.now() - now.gone >= ENGINE_BACK_MS ||
      owner.hadItsTime()
    )
      return false
    const stops = [
      awaitEngine(video, now.gone, before !== undefined, (answered) =>
        givesUp(
          video,
          answered === undefined ? reason : (LOST[answered] ?? 'refused'),
          answered ?? status,
          false,
        ),
      ),
      counts(video),
      // A seek changes currentTime. The pending playlist reads it on return
      // without starting a fresh wait for the same engine.
      whenDry(video, () => owner.again(true, reason)),
    ]
    release = () => {
      for (const stop of stops) stop()
    }
    return true
  }
  const mayWait = (
    video: HTMLVideoElement,
    { waited }: NonNullable<typeof failing>,
    only: boolean,
  ) => inHand(video) || (only && waited < AGAIN_MS)
  /** What it holds plays on meanwhile, and nothing of this is seen (#6022). */
  const holdForSource = (
    video: HTMLVideoElement,
    now: NonNullable<typeof failing>,
    isOnly: () => boolean,
    reason: LostReason,
    status: number | undefined,
  ) => {
    const stops = [
      askAgain(video, now),
      counts(video),
      elsewhere(video),
      whenDry(video, () => {
        count()
        if (isOnly()) return owner.again(true, reason)
        // Another file may play from here.
        engine.stopLoad()
        givesUp(video, reason, status, true)
      }),
    ]
    release = () => {
      for (const stop of stops) stop()
    }
  }
  /** A segment of a film that opened does not come. */
  const breaks = (video: HTMLVideoElement, kind: string, data: Failed) => {
    const status = data.response?.code
    const reason = reasonOf(data)
    release?.()
    count()
    failing ??= fails(kind)
    if (holdsForEngine(video, failing, reason, data)) return
    const mayComeBack = MAY_COME_BACK.has(reason) && !owner.hadItsTime()
    // Another file through the same Motor meets the same disk.
    const isOnly = () => reason === 'not_written' || owner.only()
    const only = isOnly()
    if (mayComeBack && mayWait(video, failing, only))
      return holdForSource(video, failing, isOnly, reason, status)
    givesUp(video, reason, status, mayComeBack && !only)
  }
  const givesUp = (
    video: HTMLVideoElement,
    reason: LostReason,
    status: number | undefined,
    mayGoOn: boolean,
  ) => {
    release?.()
    forgetSegments(video)
    const goOn = () => {
      if (over) return
      release?.()
      askSegment(video, 'main')
      failing = fails('main')
      const counted = counts(video)
      const stay = elsewhere(video)
      release = () => {
        counted()
        stay()
      }
      owner.again(true)
      engine.startLoad(video.currentTime)
    }
    owner.lost(reason, status || undefined, mayGoOn ? goOn : undefined)
    const ends = whenDry(video, () => video.dispatchEvent(new Event('error')))
    // She goes elsewhere before the film gets here: that place is asked for.
    const stay = elsewhere(video)
    release = () => {
      ends()
      stay()
    }
  }
  const parsed = 'hlsManifestParsed' as Extract<
    Parameters<typeof engine.on>[0],
    'hlsManifestParsed'
  >
  /** hls.js reads the setting right after this event, for this list alone. */
  const onPlace = () => {
    audioRequest = undefined
    playback.sounded = undefined
    playback.pending = undefined
    config.startPosition = owner.startsAt() || -1
    queueMicrotask(() => {
      config.startPosition = -1
    })
  }
  engine.on(parsed, onPlace)
  engine.on(failed, onFatal)
  return () => {
    over = true
    if (attached && voicePlayback.get(attached) === playback)
      voicePlayback.delete(attached)
    release?.()
    engine.off(parsed, onPlace)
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
