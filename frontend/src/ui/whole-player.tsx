import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { keepPagePlace } from './page-place'
import { fullscreenPill } from './player-frame'
import { isOpening, toggleWhole, watchTurns } from './player-whole'

const PILL_MS = 5000
/** The `sheet` duration of DESIGN.md, as in `fullscreenPill`. */
const FADE_MS = 200

/** After a turn the browser refused: the one tap it wants. */
function Pill({ hidden, gone }: { hidden: boolean; gone: () => void }) {
  const [fading, setFading] = useState(false)
  const leave = useEffectEvent(gone)
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const fade = setTimeout(() => setFading(true), PILL_MS)
    const end = setTimeout(() => leave(), PILL_MS + (still ? 0 : FADE_MS))
    return () => {
      clearTimeout(fade)
      clearTimeout(end)
    }
  }, [])
  return (
    <button
      type="button"
      data-theme="dark"
      data-whole-pill
      hidden={hidden}
      className={fullscreenPill + (fading ? ' opacity-0' : '')}
      onClick={({ currentTarget }) => void toggleWhole(currentTarget)}
    >
      Toque para tela cheia
    </button>
  )
}

/** The box of the player, the same from the tap to the end, whatever draws
 * the frame in it. */
export function WholePlayer({
  plays,
  covered,
  children,
}: {
  /** Whether the film plays, or will as its source starts: turned with a
   * paused one, nothing changes. */
  plays: (opening: boolean) => boolean
  /** A panel is open over the picture. */
  covered: boolean
  children: ReactNode
}) {
  const root = useRef<HTMLDivElement>(null)
  const [refused, tell] = useState(false)
  const now = useEffectEvent(() => plays(isOpening(root.current!)))
  useEffect(() => keepPagePlace(root.current!), [])
  useEffect(() => watchTurns(root.current!, () => now(), tell), [])
  return (
    // Its layers stay in it: the app's bars go over its buttons.
    <div ref={root} data-whole className="isolate w-full">
      {children}
      {refused && <Pill hidden={covered} gone={() => tell(false)} />}
    </div>
  )
}
