import type { CutRecord } from './ds/cut-game'
import { openStorage } from './open-storage'

/** The record of Acertar o corte, kept on this device. */
export const CUT_RECORD: CutRecord = {
  read: () => Number(openStorage()?.getItem('finder.cut-game.record')) || 0,
  write: (record) =>
    openStorage()?.setItem('finder.cut-game.record', String(record)),
}

/** The media element's readyState steps (HTMLMediaElement.HAVE_*). */
const HAVE_METADATA = 1
const HAVE_CURRENT_DATA = 2

/** How much of the first seconds must arrive before "Carregando" reads 100%. */
const START_SECONDS = 10

/** What loadingStep reads of the video element. */
export type LoadingMedia = Pick<
  HTMLMediaElement,
  'error' | 'readyState' | 'buffered' | 'currentTime' | 'duration'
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
 * once the first frame is there, or once the first seconds are: a paused
 * source (a switch, a resume) may wait for its first frame until Play.
 * `settled`: the browser stopped fetching, or landed a seek. */
export function loadingStep(video: LoadingMedia, settled: boolean) {
  if (video.error || video.readyState >= HAVE_CURRENT_DATA) return null
  if (video.readyState < HAVE_METADATA) return 'Conectando'
  if (settled) return null
  const ahead = startAhead(video)
  if (ahead === null) return 'Carregando'
  if (ahead >= 1) return null
  return `Carregando ${Math.round(ahead * 100)}%`
}
