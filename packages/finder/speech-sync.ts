import { useEffect, useEffectEvent, useState } from 'react'
import { knownLocalService } from './local-service'
import { listenTo } from './local-reading'
import { browserStorage } from './settings'
import { languageBase } from './subtitles'
import { cueIntervals } from './subtitle-delay'
import type { Source } from './web-player'

type AudioList = EventTarget & ArrayLike<{ language: string; enabled: boolean }>
type Alignment = { ratio: number; offset: number }
type Fit = Alignment & { track: TextTrack; key: string; source: Source }
type Ask = (alignment: object) => Promise<Alignment | null>

function spoken(audio?: AudioList) {
  if (!audio?.length) return ''
  const active = Array.from(audio).filter((t) => t.enabled)
  if (active.length !== 1) return null
  const tag = languageBase(active[0]!.language)
  return tag || (audio.length === 1 ? '' : null)
}

async function measure(
  source: Source,
  language: string,
  seconds: number,
  signal: AbortSignal,
) {
  const motor = await knownLocalService(browserStorage())
  if (!motor || signal.aborted) return
  const result = await listenTo(motor, source.file ?? source.url, signal, {
    language,
    scene: String(Math.floor(seconds)),
  })
  // Older Motors return the first audio stream without identifying it.
  if (typeof result?.audio !== 'string' || !result.streams) return
  if (result.streams !== 1 && !language) return
  if (language && language !== result.audio) return
  return { speech: result.speech?.slice(0, 300), videoFps: result.videoFps }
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

export function useSpeechSync(
  video: HTMLVideoElement | null,
  source: Source | undefined,
  raw: Record<string, boolean>,
  ask: Ask,
) {
  const request = useEffectEvent(ask)
  const [fit, setFit] = useState<Fit>()
  useEffect(() => {
    if (!video || !source?.subtitles) return
    const audio = (video as HTMLVideoElement & { audioTracks?: AudioList })
      .audioTracks
    let stop: AbortController | undefined
    let current: TextTrack | undefined
    let previous: Alignment | undefined
    let next = 0
    function cancelWindow() {
      stop?.abort()
      stop = undefined
      next = 0
    }
    function reset() {
      cancelWindow()
      previous = undefined
      setFit(undefined)
    }
    function check() {
      if (!video || !source) return
      const track = selected(video)
      if (track !== current) {
        reset()
        current = track
      }
      if (
        !track ||
        raw[trackKey(video, track)] ||
        !track.cues?.length ||
        video.seeking ||
        video.currentTime < next
      )
        return
      const language = spoken(audio)
      if (language === null) return
      const target = reference(source, track)
      if (!target) return
      const seconds = video.currentTime
      next = Infinity
      stop = new AbortController()
      const { signal } = stop
      const active = () =>
        !signal.aborted &&
        selected(video) === track &&
        spoken(audio) === language &&
        !video.seeking
      void measure(source, language, seconds, signal)
        .then((reading) => {
          const speech = reading?.speech
          if (!active() || !speech || speech.length < 20) return
          const videoFps = target.subtitleFps ? reading.videoFps : undefined
          return request({ ...target, speech, previous, videoFps })
        })
        .then((result) => {
          if (!active() || !result) return
          previous =
            result.ratio === 1 && result.offset === 0 ? undefined : result
          setFit(
            previous && {
              ...previous,
              track,
              key: trackKey(video, track),
              source,
            },
          )
        })
        .catch(() => undefined)
        .then(() => {
          // The Motor reads five minutes ahead. Overlap the next scene by
          // one minute, and retry sooner when there was too little dialogue.
          if (!signal.aborted) next = seconds + (previous ? 240 : 60)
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
  }, [source, video, raw])
  return fit && fit.source === source && !raw[fit.key] ? fit : undefined
}
