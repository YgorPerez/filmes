import {
  useEffect,
  useEffectEvent,
  useRef,
  type RefObject,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  CUT_WORDS,
  cutHintIn,
  cutIdle,
  cutPosition,
  cutPress,
  cutText,
  type CutPlay,
  type CutRound,
} from '@filmes/finder/cut-game'

// Acertar o corte (#2721): the streak game while a source starts, as the
// Android CutGame plays it. It waits for a tap, a click or Space on an empty
// part of the screen (#3181); each one after it marks the cut. The score is a
// polite live region, never role=status, which the loading step keeps.

const TICKS = Array.from({ length: 41 }, (_, tick) => tick)
const REDUCED = '(prefers-reduced-motion: reduce)'

/** Where the device keeps the record: localStorage on the web. */
export type CutRecord = { read: () => number; write: (record: number) => void }

function subscribeMotion(change: () => void) {
  const query = window.matchMedia(REDUCED)
  query.addEventListener('change', change)
  return () => query.removeEventListener('change', change)
}

/** Under `prefers-reduced-motion` the game is off. */
function useReducedMotion() {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(REDUCED).matches,
    () => true,
  )
}

/** Clicks and taps on buttons and links stay theirs. */
function interactive(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest('button, a, input, select, textarea, [role=menu]') !== null
  )
}

/** A tap or click on the loading screen, or Space anywhere but on a
 * control, starts the game and then marks the cut. */
function useCutInput(
  root: RefObject<HTMLDivElement | null>,
  press: () => void,
  off: boolean,
) {
  const act = useEffectEvent(press)
  useEffect(() => {
    if (off) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== ' ' || interactive(event.target)) return
      // The player's own Space would pause the video under the loading screen.
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) act()
    }
    const point = (event: PointerEvent) => {
      if (event.isPrimary && !interactive(event.target)) act()
    }
    const area = root.current?.closest('[data-cut-area]') ?? document
    window.addEventListener('keydown', key, true)
    area.addEventListener('pointerdown', point as EventListener)
    return () => {
      window.removeEventListener('keydown', key, true)
      area.removeEventListener('pointerdown', point as EventListener)
    }
  }, [root, off])
}

/** Moves the marker while a game runs. */
function useMarker(
  root: RefObject<HTMLDivElement | null>,
  round: CutRound | undefined,
  now: () => number,
  paused: boolean,
) {
  const clock = useEffectEvent(now)
  useEffect(() => {
    if (!round || paused) return
    let frame = 0
    const draw = () => {
      root.current?.style.setProperty(
        '--cut',
        String(cutPosition(round, clock())),
      )
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [root, round, paused])
}

/** True once the wait is long enough to say the game is there. */
function useHint(play: CutPlay, now: () => number) {
  const [due, setDue] = useState(false)
  const clock = useEffectEvent(now)
  useEffect(() => {
    const wait = cutHintIn(play, clock())
    if (wait === undefined) return
    const timer = setTimeout(() => setDue(true), wait)
    return () => clearTimeout(timer)
  }, [play])
  return due && !play.round
}

/** The ruler's ticks, the target and the marker, which the game moves. */
function CutRuler({ band }: { band: number }) {
  const width = band * 100
  return (
    <div aria-hidden className="relative h-6 w-full">
      <div className="absolute inset-0 flex items-center justify-between">
        {TICKS.map((tick) => (
          <span key={tick} className="h-1.5 w-0.5 bg-line-strong" />
        ))}
      </div>
      <div
        className="absolute inset-y-1.5 rounded-sm bg-mark"
        style={{ left: `${50 - width / 2}%`, width: `${width}%` }}
      />
      <div
        data-cut-marker
        className="absolute inset-y-0 w-1 -translate-x-1/2 bg-fg outline-2 outline-canvas"
        style={{ left: 'calc(var(--cut, 0) * 100%)' }}
      />
    </div>
  )
}

/** What the game says once it started. */
function says({ round, last }: CutPlay) {
  if (last) return cutText(last)
  return round && CUT_WORDS.prompt.web
}

const clockNow = () => performance.now()

/** The game: its hint while it waits, then the ruler, the target and the
 * moving marker, in the same room. `now` gives the clock in milliseconds; a
 * story fixes it. A caller that outlives this keeps the game in `kept`, and
 * holds it with `paused` (#3466): it hears nothing, and the marker stands. */
export function CutGame({
  record,
  now = clockNow,
  kept,
  onPlay,
  paused = false,
}: {
  record: CutRecord
  now?: () => number
  kept?: CutPlay
  onPlay?: (play: CutPlay) => void
  paused?: boolean
}) {
  const reduced = useReducedMotion()
  const [own, setOwn] = useState(() => cutIdle(now(), record.read()))
  const play = kept ?? own
  const root = useRef<HTMLDivElement>(null)
  const hint = useHint(play, now)
  useMarker(root, reduced ? undefined : play.round, now, paused)

  const press = () => {
    const next = cutPress(play, now())
    if (next.record > play.record) record.write(next.record)
    setOwn(next)
    onPlay?.(next)
  }
  useCutInput(root, press, reduced || paused)

  if (reduced) return null
  return (
    <div
      ref={root}
      className="relative flex w-full max-w-[16rem] flex-col items-center gap-3 pt-1 select-none @lg:pt-3"
    >
      {/* Two lines always: a shorter score must not move the ruler. */}
      <p aria-live="polite" className="min-h-[2lh] text-body-m font-semibold">
        {says(play)}
      </p>
      <div className="h-6 w-full">
        {play.round && <CutRuler band={play.round.band} />}
      </div>
      {hint && !paused && (
        <button
          type="button"
          className="absolute inset-0 m-auto h-11 w-fit rounded-full px-4 text-caption focus-visible:outline-2 focus-visible:outline-fg"
          onClick={press}
        >
          {CUT_WORDS.hint.touch}
        </button>
      )}
    </div>
  )
}
