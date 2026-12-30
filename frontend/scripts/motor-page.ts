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
    const attempt = new AbortController()
    const paired = () =>
      !attempt.signal.aborted &&
      document.documentElement.dataset.profile === props.person
    if (!paired()) return
    const dispatch = control({
      paired,
      command: host.command,
      release: host.release,
      async web() {
        const response = await fetch(url)
        const blob = await response.blob()
        if (!paired()) return
        host.transfers = (host.transfers ?? 0) + 1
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
        video.src = URL.createObjectURL(blob)
        await new Promise<void>((resolve) =>
          video.requestVideoFrameCallback(() => resolve()),
        )
      },
    })
    host.motor = async (action) => {
      if (action === 'stop') {
        attempt.abort()
        video.pause()
      }
      const seconds = await dispatch(action)
      if (seconds !== undefined && seconds > 0)
        await latest.current.motorProgress(seconds)
      return seconds
    }
    return () => {
      attempt.abort()
      video.pause()
      delete host.motor
      void dispatch('stop')
    }
  }, [url])
  return null
}

createRoot(document.querySelector('main')!).render(createElement(Pilot))
