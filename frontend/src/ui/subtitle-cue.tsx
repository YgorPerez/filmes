import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
  SAMPLE_CUE,
  cueData,
  subtitleHeight,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'
import './subtitle-cue.css'

// The subtitle as the Finder draws it on the web (#2045, map #2041): the player hides the browser's own cue and draws the
// lines of the track that shows here, with the Aparência da legenda of the profile (`subtitle-cue.css`, `[data-cue]`), so every
// option changes the cue at once and the cue moves up out of the way of the controls. The preview in Reprodução draws
// the same line over a still.

/** The room the player's controls take now, in px: the cue stays clear of
 * them (none while they are hidden), and of a window at the right. When
 * they cover the picture's middle (a phone's play and jumps), the line
 * waits for them to fade. */
export type CueRoom = {
  bottom: number
  top: number
  right?: number
  /** A panel at the foot, across the whole width. */
  foot?: number
  covered?: boolean
  /** The film beside a side panel, by its distance to each edge of the frame,
   * and the part it has of its size without the panel: the lines stay inside
   * it, as much smaller as it is. */
  film?: {
    left: number
    right: number
    top: number
    bottom: number
    part: number
  }
}

/** Three rows of a subtitle, each a cue of its own: the line's height and the
 * cue's padding (subtitle-cue.css), and the gaps between and over them. */
const THREE_ROWS = '4.14em - 16px'

/** Where the lines sit: near the bottom, a little higher or at the top,
 * never under the controls, and no higher than three rows fit in the film
 * (#3551). A still has no `room` to keep to: its one line, broken in two at
 * the largest size, stays inside it. */
function placement(position: string, room?: CueRoom): CSSProperties {
  const gap = 8
  if (!room)
    return position === 'top'
      ? { top: '6%' }
      : { bottom: `min(${subtitleHeight(position)}%, 100% - 2.8em)` }
  const { top = 0, bottom = 0 } = room.film ?? {}
  const inFilm = (edge: number, part: number) =>
    `${edge}px + (100% - ${top + bottom}px) * ${part / 100}`
  if (position === 'top')
    return { top: `max(${inFilm(top, 6)}, ${room.top + gap}px)` }
  const base = `min(${inFilm(bottom, subtitleHeight(position))}, 100% - ${top}px - ${THREE_ROWS})`
  return {
    top,
    bottom: `max(${base}, ${Math.max(room.bottom, room.foot ?? 0) + gap}px)`,
  }
}

/** How small the film is beside a side panel, for the size of its lines. */
const filmPart = (film: CueRoom['film']) =>
  film && ({ '--cue-film': film.part } as CSSProperties)

/** The lines of a cue, in the Aparência da legenda, over a picture. */
export function CueArea({
  appearance,
  room,
  children,
}: {
  appearance: SubtitleAppearance
  room?: CueRoom
  children: ReactNode
}) {
  return (
    <div
      aria-hidden="true"
      data-cue-frame
      style={{
        ...placement(appearance.subtitlePosition, room),
        ...filmPart(room?.film),
        ...cueData(appearance).style,
        left: room?.film?.left,
        right: (room?.film?.right ?? room?.right) || undefined,
        visibility: room?.covered ? 'hidden' : undefined,
      }}
      className="pointer-events-none absolute inset-x-0 z-[11] flex flex-col text-center transition-[top,bottom] duration-200"
    >
      {/* A tall cue uses up the space above it before any row can leave the film. */}
      <div
        data-cue-area
        style={{ paddingInline: '5%' }}
        className="mt-auto flex shrink-0 flex-col items-center gap-1"
      >
        {children}
      </div>
    </div>
  )
}

/** The look as the span's data attributes and its CSS variables. */
function cueAttributes(appearance: SubtitleAppearance) {
  const { style, ...data } = cueData(appearance)
  return { ...data, style: style as CSSProperties }
}

/** One line, styled by the appearance; a cue keeps its italics and the
 * rest of its markup (`getCueAsHTML`). */
export function CueLine({
  appearance,
  cue,
  video,
  children,
}: {
  appearance: SubtitleAppearance
  video?: HTMLVideoElement | null
  cue?: VTTCue
  children?: ReactNode
}) {
  return (
    <span
      data-cue
      {...cueAttributes(appearance)}
      ref={(element) => {
        if (!element || !cue) return
        try {
          element.replaceChildren(cue.getCueAsHTML())
        } catch {
          video?.dispatchEvent(
            new CustomEvent('subtitle-render-error', { detail: cue.track }),
          )
        }
      }}
    >
      {cue ? null : children}
    </span>
  )
}

const shownTrack = (video: HTMLVideoElement) =>
  Array.from(video.textTracks).find(
    (track) =>
      track.mode === 'showing' &&
      (track.kind === 'subtitles' || track.kind === 'captions'),
  )

/** What changes the line out of its turn. */
const CLOCK_EVENTS = [
  'playing',
  'pause',
  'ratechange',
  'seeking',
  'seeked',
  'timeupdate',
]
const TRACK_EVENTS = ['change', 'addtrack', 'removetrack']
/** A line may change this early or late, in seconds. */
const CUE_SLACK = 0.02

/** The cues `track` shows at `time`, and when the next change is. */
function cuesAt(track: TextTrack | undefined, time: number) {
  const shown: VTTCue[] = []
  let next = Infinity
  for (const cue of Array.from(track?.cues ?? []) as VTTCue[]) {
    if (cue.startTime > time) next = Math.min(next, cue.startTime)
    else if (cue.endTime > time) {
      shown.push(cue)
      next = Math.min(next, cue.endTime)
    }
  }
  return { shown, next }
}

/** Follows the cues on screen of the subtitle track that shows, whichever
 * it is, by the video's own clock; returns the cleanup. The browser's
 * `activeCues` may stay one line behind (#2695): when Chrome wakes a little
 * before a line's edge, it keeps the old line until the next edge. */
function watchCues(
  video: HTMLVideoElement,
  setCues: (cues: VTTCue[]) => void,
  findTrack: typeof shownTrack,
) {
  let timer: number | undefined
  let last: VTTCue[] = []
  let track: TextTrack | undefined
  function read() {
    window.clearTimeout(timer)
    const shownNow = findTrack(video)
    if (shownNow !== track) {
      // Its cues may still be loading: their first change says they came.
      track?.removeEventListener('cuechange', read)
      track = shownNow
      track?.addEventListener('cuechange', read)
    }
    const time = video.currentTime + CUE_SLACK
    const { shown, next } = cuesAt(track, time)
    if (shown.length !== last.length || shown.some((c, i) => c !== last[i])) {
      last = shown
      setCues(shown)
    }
    if (video.paused || video.seeking || next === Infinity) return
    timer = window.setTimeout(
      read,
      // A stalled video keeps its clock: never spin at the edge.
      Math.max(20, ((next - time) / (video.playbackRate || 1)) * 1000),
    )
  }
  for (const name of TRACK_EVENTS) video.textTracks.addEventListener(name, read)
  for (const name of CLOCK_EVENTS) video.addEventListener(name, read)
  read()
  return () => {
    window.clearTimeout(timer)
    for (const name of TRACK_EVENTS)
      video.textTracks.removeEventListener(name, read)
    for (const name of CLOCK_EVENTS) video.removeEventListener(name, read)
    track?.removeEventListener('cuechange', read)
  }
}

/** The cues on screen now of the subtitle track that shows. */
function useActiveCues(
  video: HTMLVideoElement | null,
  findTrack: typeof shownTrack,
) {
  const [cues, setCues] = useState<VTTCue[]>([])
  useEffect(
    () => (video ? watchCues(video, setCues, findTrack) : undefined),
    [video, findTrack],
  )
  return cues
}

function isDialogue(cue: VTTCue) {
  if (
    cue.vertical ||
    (cue.position !== 'auto' && Math.abs(cue.position - 50) >= 2)
  )
    return false
  if (cue.line === 'auto') return true
  return cue.snapToLines ? cue.line >= -3 && cue.line <= -1 : cue.line >= 75
}

/** The cues of a plain subtitle over the picture; while the appearance is
 * being chosen and no line shows, a sample stands in for one. */
export function SubtitleCues({
  video,
  appearance,
  room,
  sample,
  findTrack = shownTrack,
}: {
  video: HTMLVideoElement | null
  appearance: SubtitleAppearance
  room: CueRoom
  sample: boolean
  findTrack?: typeof shownTrack
}) {
  const cues = useActiveCues(video, findTrack)
  if (!cues.length && !sample) return null
  const dialogue = cues.filter(isDialogue)
  const signs = cues.filter((cue) => !isDialogue(cue))
  return (
    <>
      {signs.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[11] text-center"
          style={{
            left: room.film?.left,
            right: room.film?.right,
            top: room.film?.top,
            bottom: room.film?.bottom,
            ...filmPart(room.film),
          }}
        >
          {signs.map((cue) => (
            <div
              key={cue.startTime + '-' + cue.text}
              className="absolute"
              style={signPlacement(cue)}
            >
              <CueLine appearance={appearance} video={video} cue={cue} />
            </div>
          ))}
        </div>
      )}
      <CueArea
        appearance={appearance}
        room={sample ? { ...room, covered: false } : room}
      >
        {cues.length ? (
          dialogue.map((cue) => (
            <CueLine
              key={`${cue.startTime}-${cue.endTime}-${cue.text}`}
              appearance={appearance}
              video={video}
              cue={cue}
            />
          ))
        ) : (
          <CueLine appearance={appearance}>{SAMPLE_CUE}</CueLine>
        )}
      </CueArea>
    </>
  )
}

/** Positioned WebVTT signs use their authored anchors independently of dialogue. */
function signPlacement(cue: VTTCue): CSSProperties {
  const x = cue.position === 'auto' ? 50 : cue.position
  const y =
    cue.lineAlign === 'end' ? -100 : cue.lineAlign === 'center' ? -50 : 0
  const anchor =
    cue.positionAlign === 'line-left'
      ? 0
      : cue.positionAlign === 'line-right'
        ? -100
        : -50
  return {
    left: x + '%',
    width: cue.size + '%',
    translate: anchor + '% ' + y + '%',
    ...signLine(cue),
  }
}

/** WebVTT counts negative lines up from the bottom and percentages from the top. */
function signLine({ line, snapToLines }: VTTCue): CSSProperties {
  if (line === 'auto') return { bottom: '0em' }
  if (!snapToLines) return { top: line + '%' }
  return line < 0
    ? { bottom: (-line - 1) * 1.3 + 'em' }
    : { top: line * 1.3 + 'em' }
}
