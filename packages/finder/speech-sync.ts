import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  AnotherSubtitle,
  anotherMemory,
  type AnotherFound,
} from './another-subtitle'
import { switchNotice } from './play-labels'
import { knownLocalService } from './local-service'
import { listenTo } from './local-reading'
import { browserStorage } from './settings'
import { languageBase, signs, type ExternalSubtitle } from './subtitles'
import { kindOf } from './failure-report'
import { betweenLines, cueIntervals } from './subtitle-delay'
import {
  fitByFile,
  fitByOpenedFile,
  subtitleId,
  type FileFit,
} from './file-reference'
import type { FileReference, FileReferences } from './file-lines'
import { together, withReading, type HeardSpeech } from './heard-speech'
import { isMetered } from './playback-outcome'
import type { SubtitleFit } from './subtitle-fit'
import type { Conversion } from './converted-file'
import type { Source } from './web-player'

type AudioList = EventTarget & ArrayLike<{ language: string; enabled: boolean }>
type Alignment = { ratio: number; offset: number }
/** `by`: the file's own lines said it (#5464), or the speech. */
type Fit = SubtitleFit & {
  track: TextTrack
  key: string
  source: Source
  by: 'file' | 'speech'
}
/** Asks the server where the lines go: its status, and what it said. */
type Ask = (alignment: object) => Promise<{ status: number; body?: unknown }>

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

/** What the sync is doing for the chosen subtitle while it has no fit:
 * comparing it with the file's own lines (#5464), reading the audio, or it
 * could not; `metered`, on mobile data, where it waits for her to ask. */
export type SpeechStatus = 'comparing' | 'reading' | 'unreadable' | 'metered'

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
 * to a subtitle of the same release name is not `synced`: that is a guess. A
 * time kept for the file (#5463) is checked once she asks for it (`again`). */
function fromAudio(source: Source, track: TextTrack, again = false) {
  const external = subtitleFor(source, track.id)
  return (
    !!external &&
    external.match !== 'hash' &&
    external.provider !== 'embedded' &&
    !isSettled(external, again)
  )
}

const isSettled = ({ synced, kept }: ExternalSubtitle, again: boolean) =>
  !!synced && !(kept && again)

/** The film has the network first (#3917): it holds this much ahead, in s, or
 * all there is, before the page reads the file's index. */
const FILM_AHEAD = 5

function holdsAhead({
  readyState,
  buffered,
  currentTime,
  duration,
}: HTMLVideoElement) {
  if (readyState < 4) return false
  for (let i = 0; i < buffered.length; i++)
    if (buffered.start(i) <= currentTime && buffered.end(i) >= currentTime)
      return buffered.end(i) >= Math.min(currentTime + FILM_AHEAD, duration - 1)
  return false
}

/** The own lines of each file that plays, read once. */
const ownLines = new WeakMap<Source, ReturnType<typeof readOwnLines>>()

async function readOwnLines(source: Source, signal: AbortSignal) {
  // Loaded only when a subtitle needs it.
  const { referencesOf } = await import('./file-bytes')
  return referencesOf(source, {
    motor: () => knownLocalService(browserStorage()),
    signal,
  })
}

function ownLinesOf(source: Source, signal: AbortSignal) {
  const known = ownLines.get(source)
  if (known) return known
  const reading = readOwnLines(source, signal)
  ownLines.set(source, reading)
  const again = () => {
    if (ownLines.get(source) === reading) ownLines.delete(source)
  }
  // One given up half way is no answer for the next one who asks.
  signal.addEventListener('abort', again, { once: true })
  void reading.then(({ why }) => {
    signal.removeEventListener('abort', again)
    // Read again when it is asked again: who gives the file may be back.
    if (why === 'unreadable') again()
  }, again)
  return reading
}

/** How often the question is sent again when it gets no answer. */
const ASKED = 3
const ASKED_AGAIN_MS = 5000

type OwnLines = Pick<FileReferences, 'references'> & {
  why?: string
  failed?: string
}
type Comparing = {
  metered: boolean
  /** She asked again at this moment, in ms. */
  from?: number
  /** Hears why the page itself did not read the file, at an address or at all. */
  failed: (kind: string) => void
}

/** By the file's own lines: the page reads them, unless it is `metered`. Where
 * it cannot, the server does (#5487), which costs her network nothing. */
async function compareWithFile(
  source: Source,
  subtitle: string,
  ask: Ask,
  signal: AbortSignal,
  { metered, from, failed }: Comparing,
): Promise<FileFit> {
  const own: OwnLines = metered
    ? { references: [], why: 'unreadable' }
    : await ownLinesOf(source, signal)
  const { references, why } = own
  if (own.failed) failed(own.failed)
  if (references.length) return fitByFile(references, subtitle, ask, from)
  if (why === 'unreadable' && source.fileLines)
    return fitByOpenedFile(source.fileLines, subtitle, ask, from)
  return { why: why ?? 'no reference' }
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

/** What the player does for another subtitle to take the place of the one on
 * (#5462). */
type Swap = {
  /** She picked the one on by her own hand. */
  picked: () => boolean
  /** Shows this one, as the player's own choice. */
  show: (track: TextTrack) => void
}
/** One that took the place of another, in the time the server gave it. */
type Adopted = { track: TextTrack; fit?: Fit; sure: boolean }

const othersOf = (
  source: Source,
  track: TextTrack,
  raw: Record<string, boolean>,
) => {
  const on = subtitleFor(source, track.id)!
  return source.subtitles!.flatMap((it, index) =>
    it !== on &&
    // One she undid does not come back in another time.
    !raw[`finder-${it.match}-${index}`] &&
    it.language === on.language &&
    it.match === 'imdb' &&
    !signs({ label: it.release })
      ? (subtitleId(it.url) ?? [])
      : [],
  )
}

/** The file of a subtitle, whatever time the server gives it in. */
export const ownFile = ({ raw, url }: ExternalSubtitle) => raw ?? url

export function subtitleFor(source: Source | undefined, id: string) {
  const index = /^finder-[a-z]+-(\d+)$/.exec(id)?.[1]
  return index ? source?.subtitles?.[Number(index)] : undefined
}

function reference(source: Source, track: TextTrack, again: boolean) {
  const external = subtitleFor(source, track.id)
  if (external && !isSettled(external, again)) {
    const subtitle = subtitleId(external.url)
    if (subtitle) return { subtitle, subtitleFps: external.fps }
  }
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

/** The sync of the chosen subtitle: by the file's own lines (#5464), which its
 * index tells for the whole film, else by the audio (#2243, #2641): the speech
 * of what plays, read by the Motor on the computer or else by the browser
 * (`read`). The server lays the subtitle's lines on them. The fit moves its
 * cues, and the delay goes on top; `status` tells the chosen track's reading
 * meanwhile, and `said` hears what the file's own lines gave, and why a
 * question had no answer. */
export function useSpeechSync(
  video: HTMLVideoElement | null,
  source: Source | undefined,
  {
    listed,
    raw,
    changes,
  }: {
    listed?: Source
    raw: Record<string, boolean>
    changes?: Record<string, boolean>
  },
  ask: Ask,
  swap: Swap,
  read?: SpeechReader,
  said?: (outcome: string, ms: number) => void,
) {
  // A later batch changes the list, not the file or its current correction.
  // Only an explicit timing change should restart the same track.
  const listing = useEffectEvent(() => listed ?? source!)
  const undone = useEffectEvent(() => raw)
  const request = useEffectEvent(ask)
  const tellOutcome = useEffectEvent((outcome: string, ms: number) =>
    said?.(outcome, ms),
  )
  const reader = useEffectEvent((...args: Parameters<SpeechReader>) =>
    read!(...args),
  )
  const isPicked = useEffectEvent(() => swap.picked())
  const show = useEffectEvent((track: TextTrack) => swap.show(track))
  const reads = !!read
  const film = useRef(anotherMemory())
  const adopted = useRef<Adopted>(undefined)
  /** `own` took the place of `before` by itself, in this source or in one
   * before it: their times are of a source, and they are of the film. */
  const [replaced, setReplaced] = useState<{ own: string; before: string }>()
  const [notice, setNotice] = useState<{ text: string }>()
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
    const events = new AbortController()
    let stop: AbortController | undefined
    let current: TextTrack | undefined
    let heard = audioKey(playingAudio(video))
    let previous: Alignment | undefined
    let next = 0
    let misses = 0
    /** The time of this subtitle is known for the whole film: by the file's own
     * lines, or by the speech of far parts of it (#5438). Nothing listens. */
    let settled = false
    /** The file's own lines do not say it. */
    let compared = false
    let readings: HeardSpeech[] = []
    let references: FileReference[] = []
    let failures = 0
    /** Gives up a change that waits for the line on the screen to go. */
    let giveUp: () => void = () => undefined
    function cancelWindow() {
      stop?.abort()
      stop = undefined
      next = 0
    }
    function reset() {
      cancelWindow()
      giveUp()
      previous = undefined
      misses = 0
      readings = []
      settled = false
      compared = false
      failures = 0
      setFit(undefined)
      // An unreadable file stays told until a new reading replaces it.
      setStatus((shown) => (shown?.state === 'unreadable' ? shown : undefined))
    }
    function tell(key: string, state?: SpeechStatus) {
      setStatus((shown) =>
        shown?.source === source && shown?.key === key && shown?.state === state
          ? shown
          : state && { source: source!, key, state },
      )
    }
    /** Between two lines, or at once when she asked for it. */
    function change(track: TextTrack, key: string, to: () => void) {
      giveUp()
      if (changes?.[key] === false) to()
      else giveUp = betweenLines(video!, track, to)
    }
    const another = new AnotherSubtitle(
      {
        now() {
          const track = selected(video!)
          if (!track || !fromAudio(listing(), track) || settled || previous)
            return
          const asked = undone()[trackKey(video!, track)]
          // On mobile data only the server reads the file (#5487).
          if (asked) return
          if (asked === undefined && isMetered() && !source!.fileLines) return
          return {
            others: othersOf(listing(), track, undone()),
            picked: isPicked(),
            known: {
              ...(references.length
                ? {
                    references: references
                      .slice(0, 3)
                      .map(({ starts, whole }) => ({ starts, whole })),
                  }
                : source!.fileLines && { fileLines: source!.fileLines }),
              ...(readings.length && together(readings)),
            },
          }
        },
        ask: request,
        change: takesPlace,
        helpless: () =>
          setNotice({ text: switchNotice({ kind: 'subtitle-off-time' }) }),
      },
      film.current,
    )
    /** Its lines come first, then it takes the place between two of them. */
    function takesPlace({ subtitle, alignment, sure = false }: AnotherFound) {
      const from = current
      const external = listing().subtitles!.find(
        ({ url }) => subtitleId(url) === subtitle,
      )
      const element = Array.from(video!.querySelectorAll('track')).find(
        ({ id }) => subtitleFor(listing(), id) === external,
      )
      if (!from || !external || !element) return
      const { track } = element
      const ready = () => {
        if (selected(video!) !== from || settled || previous) return
        const key = trackKey(video!, track)
        // One the server had moved by the same guess is in its time already.
        const fit =
          alignment && !(external.raw && !sure)
            ? { ...alignment, track, key, source: source!, by: 'file' as const }
            : undefined
        setFit(fit)
        giveUp()
        giveUp = betweenLines(video!, from, () => {
          adopted.current = { track, fit, sure }
          setReplaced({
            own: ownFile(external),
            before: ownFile(subtitleFor(listing(), from.id)!),
          })
          setNotice({ text: switchNotice({ kind: 'another-subtitle' }) })
          show(track)
        })
      }
      const { signal } = events
      // The fit is for the lines as they came.
      const own = sure && external.raw
      if (own) element.src = own
      track.mode = 'hidden'
      if (!own && track.cues?.length) ready()
      else element.addEventListener('load', ready, { once: true, signal })
    }
    /** What is on now is looked after for as long as it has no time. */
    function watch(track?: TextTrack) {
      const external = track && subtitleFor(listing(), track.id)
      const id =
        external && fromAudio(listing(), track) && subtitleId(external.url)
      if (id) another.begin(id)
      else another.end()
      const kept = adopted.current
      if (!kept || kept.track !== track || !track) return
      settled = kept.sure
      setFit(kept.fit)
    }
    function compare(
      track: TextTrack,
      key: string,
      subtitle: string,
      metered: boolean,
    ) {
      tell(key, 'comparing')
      if (!holdsAhead(video!)) return
      next = Infinity
      stop = new AbortController()
      const { signal } = stop
      const since = performance.now()
      const active = () => !signal.aborted && selected(video!) === track
      void compareWithFile(source!, subtitle, request, events.signal, {
        metered,
        from:
          changes?.[key] === false
            ? Math.round(video!.currentTime * 1000)
            : undefined,
        failed: (kind) => tellOutcome(`file not read ${kind}`, 0),
      }).then(
        (found) => {
          if (!active()) return
          compared = true
          if (!metered)
            void ownLinesOf(source!, events.signal).then(
              (read) => {
                references = read.references
              },
              // It was told above, as what the comparison gave.
              () => undefined,
            )
          tellOutcome(
            'file ' +
              (found.fit ? (found.right ? 'right' : 'fitted') : found.why),
            Math.round(performance.now() - since),
          )
          if (!found.fit) {
            tell(key)
            next = 0
            return check()
          }
          settled = true
          const own = { ...found.fit, track, key, source: source! }
          change(track, key, () => {
            setFit({ ...own, by: 'file' })
            tell(key)
          })
        },
        (error: unknown) => {
          // No answer: the connection may be back in a while, paused or not.
          if (!active()) return
          compared = ++failures === ASKED
          if (compared) tellOutcome(`file no answer ${kindOf(error)}`, 0)
          window.setTimeout(
            () => {
              if (!active()) return
              next = 0
              check()
            },
            compared ? 0 : ASKED_AGAIN_MS,
          )
        },
      )
    }
    function check() {
      if (!video || !source) return
      const track = selected(video)
      const playing = playingAudio(video)
      if (track !== current || (!settled && audioKey(playing) !== heard)) {
        reset()
        current = track
        heard = audioKey(playing)
        watch(track)
      }
      if (!video.seeking) another.reaches(video.currentTime)
      if (
        !track ||
        settled ||
        undone()[trackKey(video, track)] ||
        !track.cues?.length ||
        video.seeking ||
        video.currentTime < next
      )
        return
      const key = trackKey(video, track)
      const again = changes?.[key] === false
      const target = reference(listing(), track, again)
      if (!target) return
      const byTitle = fromAudio(listing(), track, again)
      // Mobile data pays for nothing she did not ask for (#5457).
      const metered = !again && isMetered()
      if (
        byTitle &&
        !compared &&
        target.subtitle &&
        (!metered || source.fileLines)
      )
        return compare(track, key, target.subtitle, metered)
      if (metered) return byTitle ? tell(key, 'metered') : undefined
      const browser =
        reads && playing && byTitle ? { read: reader, playing } : undefined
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
      if (browser) tell(key, 'reading')
      let wait = 60
      void measure(source, audio, seconds, signal, browser)
        .then((reading) => {
          if (!active()) return
          if (reading === 'unreadable') {
            tell(key, 'unreadable')
            // Real-Debrid's converter may be down, and come back.
            if (!source.converted) wait = Infinity
            return
          }
          if (reading) wait = reading.again
          const speech = reading?.speech
          if (!speech || speech.length < 20) return
          const videoFps = target.subtitleFps ? reading.videoFps : undefined
          // Lines seen as they show are only those of this reading.
          readings = withReading(target.subtitle ? readings : [], {
            speech,
            heard: reading.heard,
          })
          return request({
            ...target,
            ...together(readings),
            previous,
            videoFps,
          })
        })
        .then((answer) => {
          if (!active() || !answer) return
          if (answer.status !== 200)
            return tellOutcome(`speech no answer http ${answer.status}`, 0)
          const { alignment: result, confirmed } = answer.body as {
            alignment: Alignment | null
            confirmed?: true
          }
          // Also with no change to make: the time it has is the right one.
          if (confirmed) settled = true
          if (!result) return
          previous =
            result.ratio === 1 && result.offset === 0 ? undefined : result
          const own = previous && { ...previous, track, key, source }
          change(track, key, () => setFit(own && { ...own, by: 'speech' }))
        })
        .catch((error: unknown) => {
          if (active()) tellOutcome(`speech no answer ${kindOf(error)}`, 0)
        })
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
          next = wait === Infinity ? wait : seconds + (previous ? wait : retry)
        })
    }
    const restart = () => {
      // Another voice of the same file changes nothing of what its own lines
      // said.
      if (!settled || selected(video) !== current) reset()
      check()
    }
    const options = { signal: events.signal }
    for (const name of ['change', 'addtrack', 'removetrack']) {
      audio?.addEventListener(name, restart, options)
      video.textTracks.addEventListener(name, check, options)
    }
    video.addEventListener('load', check, { ...options, capture: true })
    video.addEventListener('seeking', cancelWindow, options)
    for (const name of ['seeked', 'timeupdate', 'progress', 'canplaythrough'])
      video.addEventListener(name, check, options)
    restart()
    return () => {
      events.abort()
      stop?.abort()
      giveUp()
    }
  }, [source, video, changes, reads])
  return {
    fit: fit && fit.source === source && !raw[fit.key] ? fit : undefined,
    replaced,
    notice,
    status: status?.source === source ? status : undefined,
  }
}
