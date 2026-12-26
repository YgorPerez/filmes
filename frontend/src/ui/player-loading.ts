import { useMemo, useState } from 'react'
import type { FilmPlayerProps } from '@filmes/finder/web-player'
import {
  cutIdle,
  cutPause,
  cutResume,
  type CutPlay,
} from '@filmes/finder/cut-game'
import type { CutRecord } from './ds/cut-game'
import { DRAWING_CHANGED, type Drawing } from './drawn-picture/drawing'
import { openStorage } from './open-storage'

/** The record of Acertar o corte, kept on this device. */
export const CUT_RECORD: CutRecord = {
  read: () => Number(openStorage()?.getItem('finder.cut-game.record')) || 0,
  write: (record) =>
    openStorage()?.setItem('finder.cut-game.record', String(record)),
}

/** The panel over the picture. */
export type OpenPanel = {
  kind:
    | 'choices'
    | 'quality'
    | 'episodes'
    | 'voice'
    | 'subtitles'
    | 'details'
    | 'options'
    | 'speed'
  /** Opened on the loading screen (#3466): it outlives the search and each
   * source that starts. */
  opening?: boolean
  /** She picked something in it. */
  picked?: boolean
  /** The menu it was opened from, which is the way back: the sheet of the
   * small player's one button (#3654), or Opções (#3780). */
  within?: OpenPanel['kind']
  /** On that menu: the panel she came back from. */
  last?: OpenPanel['kind']
}

/** What outlives every tree that draws a loading screen (`Searching`, and
 * each source's), so it goes on from one to the next: Acertar o corte, which
 * ends with the first frame or with the player (a failure, a cancel), and the
 * panel. An open panel stops the game where it is (#3466). */
export type Wait = {
  cut?: CutPlay
  setCut: (cut?: CutPlay) => void
  panel?: OpenPanel
  show: (panel?: OpenPanel) => void
  /** The first frame came: the game is over, and the panel is the film's. */
  over: () => void
  /** A source leaves the screen, with the panel opened over its film. */
  leave: () => void
}

const newCut = () => cutIdle(performance.now(), CUT_RECORD.read())

export function useWait(): Wait & {
  /** The play failed (#3777): the next one starts with no panel open and a new
   * game. */
  fail: () => void
} {
  const [cut, setCut] = useState<CutPlay | undefined>(newCut)
  const [panel, setPanel] = useState<OpenPanel>()
  const acts = useMemo(
    () => ({
      show(next?: OpenPanel) {
        const now = performance.now()
        setPanel(next)
        setCut((play) => play && (next ? cutPause : cutResume)(play, now))
      },
      over() {
        setCut(undefined)
        setPanel(
          (open) =>
            open && { kind: open.kind, within: open.within, last: open.last },
        )
      },
      fail() {
        setCut(newCut())
        setPanel(undefined)
      },
      leave: () => setPanel((open) => (open?.opening ? open : undefined)),
    }),
    [],
  )
  return { cut, setCut, panel, ...acts }
}

export function episodeLine({
  details,
  episode,
}: Pick<FilmPlayerProps, 'details' | 'episode'>) {
  return (
    episode && [episode.code, details?.episodeTitle].filter(Boolean).join(' · ')
  )
}

/** The media element's readyState steps (HTMLMediaElement.HAVE_*). */
const HAVE_METADATA = 1
const HAVE_CURRENT_DATA = 2

/** How much of the first seconds must arrive before "Carregando" reads 100%. */
const START_SECONDS = 10

/** What loadingStep reads of the video element. */
export type LoadingMedia = Pick<
  HTMLMediaElement,
  'error' | 'readyState' | 'buffered' | 'currentTime' | 'duration' | 'paused'
>

/** The share of the first seconds the browser already has, or null when the
 * playhead is outside every buffered range. */
function startAhead({ buffered, currentTime, duration }: LoadingMedia) {
  for (let i = 0; i < buffered.length; i++) {
    if (buffered.start(i) > currentTime || buffered.end(i) < currentTime)
      continue
    const end = Math.min(duration || Infinity, currentTime + START_SECONDS)
    return (buffered.end(i) - currentTime) / (end - currentTime)
  }
  return null
}

/** The real step of a source that is starting: the browser is reaching the
 * file, or it has the file's header and is loading the first seconds. Null
 * only once the first frame is there (#3237), whatever the browser fetched
 * before it. A paused source (a switch, a resume, a refused autoplay) may
 * wait for its first frame until Play, so for it the first seconds are
 * enough: the loading screen must not cover the button. One that failed is
 * still loading: another takes its place, or the player leaves the page.
 * `settled`: the browser stopped fetching, or landed a seek. */
export function loadingStep(video: LoadingMedia, settled: boolean) {
  if (video.readyState >= HAVE_CURRENT_DATA) return null
  if (video.error || video.readyState < HAVE_METADATA) return 'Conectando'
  if (video.paused && settled) return null
  const ahead = startAhead(video)
  if (ahead === null) return 'Carregando'
  if (video.paused && ahead >= 1) return null
  return `Carregando ${Math.min(100, Math.round(ahead * 100))}%`
}

const LOADING_EVENTS = [
  'loadedmetadata',
  'progress',
  'loadeddata',
  'canplay',
  'seeked',
  'suspend',
  'play',
  'pause',
  'error',
  DRAWING_CHANGED,
]

/** Whether the film's first frame is on the screen. Under a picture the page
 * draws (`drawing`), the element is ready with the sound alone. A drawing that
 * ends before its first frame leaves the film to another stream, whose frame
 * is the element's own. */
function firstFrame(
  video: LoadingMedia & { videoWidth?: number },
  drawing: () => Pick<Drawing, 'state'> | undefined,
) {
  let drawn = false
  return () => {
    const now = drawing()
    if (now) drawn = now.state === 'starting'
    else if (video.videoWidth) drawn = false
    return !drawn && video.readyState >= HAVE_CURRENT_DATA
  }
}

/** Tells `setStep` each loading step until the first frame; returns its
 * cleanup. */
export function watchLoading(
  video: LoadingMedia & EventTarget,
  setStep: (step: string | null) => void,
  drawing: () => Pick<Drawing, 'state'> | undefined = () => undefined,
) {
  let settled = false
  const shows = firstFrame(video, drawing)
  const stop = () => {
    for (const name of LOADING_EVENTS) video.removeEventListener(name, read)
  }
  function read(event?: Event) {
    // The browser has what it wants until Play asks it for more.
    if (event?.type === 'suspend' || event?.type === 'seeked') settled = true
    const shown = shows()
    const step = loadingStep(video, settled)
    const sounds = !shown && video.readyState >= HAVE_CURRENT_DATA
    setStep(sounds ? 'Carregando' : step)
    if (shown) stop()
  }
  for (const name of LOADING_EVENTS) video.addEventListener(name, read)
  read()
  return stop
}
