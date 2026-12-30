// Only bundled in memory by the offline Windows pilot.
import { usePlayer, type FilmPlayerProps } from '@filmes/finder/web-player'
import { createElement, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { control, matchesFixture, type Action } from './motor-control.ts'

const props: FilmPlayerProps = {
  household: 'home',
  person: 'pilot',
  film: 'tt9000101',
  position: 0,
  resumeNow: true,
  profile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 1080,
    subtitlesOnlyWhenAudioDiffers: false,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
}

const host = window as Window &
  typeof globalThis & {
    command: (action: Action) => Promise<number>
    release: () => Promise<void>
    motor?: ReturnType<typeof control>
    transfers?: number
  }
const video = document.querySelector('video')!
async function download(url: string, signal: AbortSignal) {
  try {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error('fixture HTTP ' + response.status)
    return await response.blob()
  } catch (error) {
    // An intentional stop cancels the in-flight download.
    if (!signal.aborted) throw error
  }
}

// Keep the blob available for later range reads until this playback stops.
async function playBlob(blob: Blob, signal: AbortSignal) {
  const src = URL.createObjectURL(blob)
  try {
    video.src = src
    await new Promise<void>((resolve) => {
      if (signal.aborted) resolve()
      else signal.addEventListener('abort', () => resolve(), { once: true })
    })
  } finally {
    URL.revokeObjectURL(src)
  }
}

function firstFrame(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const frame = video.requestVideoFrameCallback(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    })
    function cancel() {
      video.cancelVideoFrameCallback(frame)
      resolve()
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

function watchProfile(stop: () => void) {
  const profile = new MutationObserver(stop)
  profile.observe(document.documentElement, {
    attributeFilter: ['data-profile'],
  })
  return () => profile.disconnect()
}

type PlayerRef = { current: ReturnType<typeof usePlayer> }

function attachVideo(latest: PlayerRef, paired: () => boolean) {
  latest.current.attach(video)
  video.onloadedmetadata = () => {
    if (paired()) latest.current.loaded(video)
  }
  video.onpause = () => {
    if (paired()) latest.current.save(video)
  }
  video.ontimeupdate = () => {
    if (paired()) latest.current.track(video)
  }
}

function connect(url: string, latest: PlayerRef) {
  const attempt = new AbortController()
  const paired = () =>
    !attempt.signal.aborted &&
    document.documentElement.dataset.profile === props.person
  if (!paired()) return
  function stop() {
    if (attempt.signal.aborted) return
    disconnect()
    if (latest.current.video() === video) {
      video.pause()
      if (paired()) latest.current.save(video)
      latest.current.attach(null)
    }
    attempt.abort()
  }
  const dispatch = control({
    paired,
    command: host.command,
    release: host.release,
    async web() {
      const blob = await download(url, attempt.signal)
      if (!blob || !paired()) return
      host.transfers = (host.transfers ?? 0) + 1
      attachVideo(latest, paired)
      await Promise.race([
        playBlob(blob, attempt.signal),
        firstFrame(attempt.signal),
      ])
    },
  })
  const disconnect = watchProfile(() => {
    if (paired()) return
    stop()
    void dispatch('stop')
  })
  async function saveProgress(seconds?: number) {
    if (paired() && seconds !== undefined && seconds > 0)
      await latest.current.motorProgress(seconds)
  }
  host.motor = async (action) => {
    if (action === 'stop' || !paired()) stop()
    const seconds = await dispatch(action)
    await saveProgress(seconds)
    return seconds
  }
  return () => {
    stop()
    delete host.motor
    void dispatch('stop')
  }
}

function Pilot() {
  const player = usePlayer(props, () => {})
  const latest = useRef(player)
  useEffect(() => {
    latest.current = player
  })
  const { source, pickedQuality } = player
  const url =
    source && matchesFixture(source, props.person, pickedQuality)
      ? source.url
      : undefined
  useEffect(() => {
    if (!url) return
    return connect(url, latest)
  }, [url])
  return null
}

createRoot(document.querySelector('main')!).render(createElement(Pilot))
