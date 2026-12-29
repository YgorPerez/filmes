import { useEffect, useEffectEvent, useState } from 'react'
import { knownLocalService } from './local-service'
import { listenTo } from './local-reading'
import { browserStorage } from './settings'
import { languageBase } from './subtitles'
import { cueIntervals } from './subtitle-delay'
import type { Conversion } from './converted-file'
import type { Source } from './web-player'

type AudioList = EventTarget & ArrayLike<{ language: string; enabled: boolean }>
type Alignment = { ratio: number; offset: number }
type Fit = Alignment & { track: TextTrack; key: string; source: Source }
type Ask = (alignment: object) => Promise<Alignment | null>

/** Which of the file's audio tracks plays: the container's `id` the player
 * switched to (embedded-audio.ts), the `position` (from 1) the browser's
 * list enables, or neither for the first, which a browser with no list
 * plays. */
type SpeechAudio = { id?: number; position?: number }

/** Reads the speech of `seconds` of the file's audio from `from` (s) in the
 * browser, as `[start, end]` in ms (#2641), and `to` where it stopped (s);
 * `unreadable` when this page
 * cannot read the file (a stream of another site without CORS). A Real-Debrid
 * link is one: its audio comes from the `converted` version (#2936). */
export type SpeechReader = (request: {
  url: string
  converted?: Conversion
  audio: SpeechAudio
  from: number
  seconds: number
  signal: AbortSignal
}) => Promise<{ speech: number[][]; to: number } | { unreadable: true }>

/** What the sync by the audio is doing for the chosen subtitle while it has
 * no fit: reading the audio, or it could not. */
export type SpeechStatus = 'reading' | 'unreadable'

/** Seconds of audio the browser reads at a time: about forty lines of
 * dialogue, and two minutes of the file to download again. In a minute and a
 * half even clear speech was at times too little to be sure of (#5438). */
const BROWSER_SECONDS = 120
/** After a fit, the browser checks it again this much later. */
const BROWSER_AGAIN = 900
/** When what the browser read fits nothing, it reads on past it, then waits
 * twice as long each time: a film whose audio never fits downloads a few
 * minutes of it again, not all of it. */
const browserRetry = (misses: number) =>
  Math.min(BROWSER_SECONDS * 2 ** (misses - 1), BROWSER_AGAIN)

function spoken(audio?: AudioList) {
  if (!audio?.length) return ''
  const active = Array.from(audio).filter((t) => t.enabled)
  if (active.length !== 1) return null
  const tag = languageBase(active[0]!.language)
  return tag || (audio.length === 1 ? '' : null)
}

/** The track that plays, or null when the browser enables none or many. */
function playingAudio(video: HTMLVideoElement): SpeechAudio | null {
  const chosen = video.dataset.audioTrack
  if (chosen) return { id: Number(chosen) }
  const list = (video as HTMLVideoElement & { audioTracks?: AudioList })
    .audioTracks
  if (!list?.length) return {}
  const enabled = Array.from(list).flatMap((t, i) => (t.enabled ? [i] : []))
  return enabled.length === 1 ? { position: enabled[0]! + 1 } : null
}

const audioKey = (audio: SpeechAudio | null) => JSON.stringify(audio)

/** Only a subtitle found by the title (or translated) is synced by the
 * browser on its own: the file's own and one matched by its hash already
 * follow it, and one the server aligned to them (`synced`) too. One aligned
 * to a subtitle of the same release name is not `synced`: that is a guess. */
function fromAudio(source: Source, track: TextTrack) {
  const external = subtitleFor(source, track.id)
  return (
    !!external &&
    external.match !== 'hash' &&
    external.provider !== 'embedded' &&
    !external.synced
  )
}

type Measured = {
  speech?: number[][]
  /** What was listened to, in ms: the rest of the film is not silence. */
  heard?: number[][]
  videoFps?: number
  again: number
}

async function measure(
  source: Source,
  audio: AudioList | undefined,
  seconds: number,
  signal: AbortSignal,
  browser: { read: SpeechReader; playing: SpeechAudio } | undefined,
): Promise<Measured | 'unreadable' | undefined> {
  const motor = await knownLocalService(browserStorage())
  if (signal.aborted) return
  if (!motor) {
    if (!browser) return
    const reading = await browser.read({
      url: source.file ?? source.url,
      converted: source.converted,
      audio: browser.playing,
      from: seconds,
      seconds: BROWSER_SECONDS,
      signal,
    })
    if ('unreadable' in reading) return 'unreadable'
    const speech = reading.speech.slice(0, 300)
    const start = Math.min(seconds * 1000, speech[0]?.[0] ?? Infinity)
    const end = Math.max(
      speech.length < 300 ? reading.to * 1000 : 0,
      speech.at(-1)?.[1] ?? 0,
    )
    return {
      speech,
      heard: [[Math.floor(start), Math.ceil(end)]],
      again: BROWSER_AGAIN,
    }
  }
  const language = spoken(audio)
  if (language === null) return
  const result = await listenTo(motor, source.file ?? source.url, signal, {
    language,
    scene: String(Math.floor(seconds)),
  })
  // Older Motors return the first audio stream without identifying it.
  if (typeof result?.audio !== 'string' || !result.streams) return
  if (result.streams !== 1 && !language) return
  if (language && language !== result.audio) return
  // The Motor reads five minutes ahead. Overlap the next scene by one minute.
  return {
    speech: result.speech?.slice(0, 300),
    videoFps: result.videoFps,
    again: 240,
  }
}

export function subtitleFor(source: Source | undefined, id: string) {
  const index = /^finder-[a-z]+-(\d+)$/.exec(id)?.[1]
  return index ? source?.subtitles?.[Number(index)] : undefined
}

function reference(source: Source, track: TextTrack) {
  const external = subtitleFor(source, track.id)
  const subtitle =
    external &&
    !external.synced &&
    /\/([a-f0-9]{32})\.vtt$/.exec(external.url)?.[1]
  if (subtitle) return { subtitle, subtitleFps: external.fps }
  const cues = cueIntervals(track)
  return cues.length >= 20 ? { cues } : null
}

// Video.js gives an embedded track with no native id this key in the menu.
function trackKey(video: HTMLVideoElement, track: TextTrack) {
  const index = Array.from(video.textTracks).indexOf(track)
  return (
    track.id || `track:${index}:${track.kind}:${track.language}:${track.label}`
  )
}

function selected(video: HTMLVideoElement) {
  return Array.from(video.textTracks).find(
    (t) =>
      (t.kind === 'subtitles' || t.kind === 'captions') &&
      t.mode === 'showing' &&
      !/forced|forçad/i.test(t.label),
  )
}

/** Sync by the audio (#2243, #2641): the speech of what plays, read by the
 * Motor on the computer or else by the browser (`read`), aligned by the
 * server with the chosen subtitle's lines. The fit moves its cues, and the
 * delay goes on top; `status` tells the chosen track's reading meanwhile. */
export function useSpeechSync(
  video: HTMLVideoElement | null,
  source: Source | undefined,
  raw: Record<string, boolean>,
  ask: Ask,
  read?: SpeechReader,
) {
  const request = useEffectEvent(ask)
  const reader = useEffectEvent((...args: Parameters<SpeechReader>) =>
    read!(...args),
  )
  const reads = !!read
  const [fit, setFit] = useState<Fit>()
  const [status, setStatus] = useState<{
    source: Source
    key: string
    state: SpeechStatus
  }>()
  useEffect(() => {
    if (!video || !source?.subtitles) return
    const audio = (video as HTMLVideoElement & { audioTracks?: AudioList })
      .audioTracks
    let stop: AbortController | undefined
    let current: TextTrack | undefined
    let heard = audioKey(playingAudio(video))
    let previous: Alignment | undefined
    let next = 0
    let misses = 0
    function cancelWindow() {
      stop?.abort()
      stop = undefined
      next = 0
    }
    function reset() {
      cancelWindow()
      previous = undefined
      misses = 0
      setFit(undefined)
      // An unreadable file stays told until a new reading replaces it.
      setStatus((shown) => (shown?.state === 'reading' ? undefined : shown))
    }
    function check() {
      if (!video || !source) return
      const track = selected(video)
      const playing = playingAudio(video)
      if (track !== current || audioKey(playing) !== heard) {
        reset()
        current = track
        heard = audioKey(playing)
      }
      if (
        !track ||
        raw[trackKey(video, track)] ||
        !track.cues?.length ||
        video.seeking ||
        video.currentTime < next
      )
        return
      const target = reference(source, track)
      if (!target) return
      const key = trackKey(video, track)
      const browser =
        reads && playing && fromAudio(source, track)
          ? { read: reader, playing }
          : undefined
      const seconds = video.currentTime
      next = Infinity
      stop = new AbortController()
      const { signal } = stop
      const language = spoken(audio)
      const active = () =>
        !signal.aborted &&
        selected(video) === track &&
        spoken(audio) === language &&
        audioKey(playingAudio(video)) === heard &&
        !video.seeking
      const tell = (state?: SpeechStatus) =>
        setStatus(state && { source, key, state })
      if (browser) tell('reading')
      let again = 60
      void measure(source, audio, seconds, signal, browser)
        .then((reading) => {
          if (!active()) return
          if (reading === 'unreadable') {
            tell('unreadable')
            // Real-Debrid's converter may be down, and come back.
            if (!source.converted) again = Infinity
            return
          }
          if (reading) again = reading.again
          const speech = reading?.speech
          if (!speech || speech.length < 20) return
          const videoFps = target.subtitleFps ? reading.videoFps : undefined
          return request({
            ...target,
            speech,
            heard: reading.heard,
            previous,
            videoFps,
          })
        })
        .then((result) => {
          if (!active() || !result) return
          previous =
            result.ratio === 1 && result.offset === 0 ? undefined : result
          setFit(previous && { ...previous, track, key, source })
        })
        .catch(() => undefined)
        .then(() => {
          if (signal.aborted) return
          setStatus((shown) =>
            shown?.key === key && shown.state === 'reading' ? undefined : shown,
          )
          if (previous) misses = 0
          else misses++
          // Retry sooner when there was too little dialogue; an unreadable
          // file waits for Sincronizar de novo.
          const retry = browser ? browserRetry(misses) : 60
          next =
            again === Infinity ? again : seconds + (previous ? again : retry)
        })
    }
    const restart = () => {
      reset()
      check()
    }
    const events = new AbortController()
    const options = { signal: events.signal }
    for (const name of ['change', 'addtrack', 'removetrack']) {
      audio?.addEventListener(name, restart, options)
      video.textTracks.addEventListener(name, check, options)
    }
    video.addEventListener('load', check, { ...options, capture: true })
    video.addEventListener('seeking', cancelWindow, options)
    video.addEventListener('seeked', check, options)
    video.addEventListener('timeupdate', check, options)
    restart()
    return () => {
      events.abort()
      stop?.abort()
    }
  }, [source, video, raw, reads])
  return {
    fit: fit && fit.source === source && !raw[fit.key] ? fit : undefined,
    status: status?.source === source ? status : undefined,
  }
}
