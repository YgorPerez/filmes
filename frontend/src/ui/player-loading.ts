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
]

/** Tells `setStep` each loading step until the first frame; returns its
 * cleanup. */
export function watchLoading(
  video: LoadingMedia & EventTarget,
  setStep: (step: string | null) => void,
) {
  let settled = false
  const stop = () => {
    for (const name of LOADING_EVENTS) video.removeEventListener(name, read)
  }
  function read(event?: Event) {
    // The browser has what it wants until Play asks it for more.
    if (event?.type === 'suspend' || event?.type === 'seeked') settled = true
    setStep(loadingStep(video, settled))
    if (video.readyState >= HAVE_CURRENT_DATA) stop()
  }
  for (const name of LOADING_EVENTS) video.addEventListener(name, read)
  read()
  return stop
}
