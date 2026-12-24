import {
  useEffect,
  useEffectEvent,
  useRef,
  type RefObject,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  cutAttempt,
  cutPosition,
  cutStart,
  cutText,
  type CutPlay,
} from '@filmes/finder/cut-game'

// Acertar o corte (#2721): the streak game while a source starts, as the
// Android CutGame plays it. A tap, a click or Space marks the cut; the score
// is a polite live region, never role=status, which the loading step keeps.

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
 * control, marks the cut. */
function useCutInput(
  marker: RefObject<HTMLDivElement | null>,
  attempt: () => void,
  off: boolean,
) {
  const act = useEffectEvent(attempt)
  useEffect(() => {
    if (off) return
    const key = (event: KeyboardEvent) => {
      if (event.key !== ' ' || interactive(event.target)) return
      // The player's own Space would pause the video under the loading screen.
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) act()
    }
    const press = (event: PointerEvent) => {
      if (event.isPrimary && !interactive(event.target)) act()
    }
    const area = marker.current?.closest('[data-cut-area]') ?? document
    window.addEventListener('keydown', key, true)
    area.addEventListener('pointerdown', press as EventListener)
    return () => {
      window.removeEventListener('keydown', key, true)
      area.removeEventListener('pointerdown', press as EventListener)
    }
  }, [marker, off])
}

/** The ruler's ticks, the target and the marker, which the game moves. */
function CutRuler({
  band,
  marker,
}: {
  band: number
  marker: RefObject<HTMLDivElement | null>
}) {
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
        ref={marker}
        data-cut-marker
        className="absolute inset-y-0 w-1 -translate-x-1/2 bg-fg outline-2 outline-canvas"
        style={{ left: 'calc(var(--cut, 0) * 100%)' }}
      />
    </div>
  )
}

/** The game, with the ruler, the target and the moving marker. `now` gives
 * the clock in milliseconds; a story fixes it. A caller that outlives this
 * keeps the game in `kept`, and a new one goes on from it (#3237). */
export function CutGame({
  record,
  now = () => performance.now(),
  kept,
  onPlay,
}: {
  record: CutRecord
  now?: () => number
  kept?: CutPlay
  onPlay?: (play: CutPlay) => void
}) {
  const reduced = useReducedMotion()
  const clock = useEffectEvent(() => now())
  // The game starts with the loading screen.
  const [own, setOwn] = useState<CutPlay>(() => ({
    round: cutStart(now(), record.read()),
  }))
  const { round, last } = kept ?? own
  const marker = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (reduced) return
    let frame = 0
    const draw = () => {
      marker.current?.style.setProperty(
        '--cut',
        String(cutPosition(round, clock())),
      )
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(frame)
  }, [round, reduced])

  const attempt = () => {
    const result = cutAttempt(round, now())
    if (result.round.record > round.record) record.write(result.round.record)
    const next = { round: result.round, last: result }
    setOwn(next)
    onPlay?.(next)
  }
  useCutInput(marker, attempt, reduced)

  if (reduced) return null
  return (
    <div className="flex w-full max-w-[16rem] flex-col items-center gap-3 pt-1 select-none @lg:pt-3">
      {/* Two lines always: a shorter score must not move the ruler. */}
      <p aria-live="polite" className="min-h-[2lh] text-body-m font-semibold">
        {last
          ? cutText(last)
          : 'Acertar o corte · Toque ou Espaço na hora certa'}
      </p>
      <CutRuler band={round.band} marker={marker} />
    </div>
  )
}
