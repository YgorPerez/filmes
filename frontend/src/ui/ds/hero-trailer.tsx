import {
  TRAILER_HELLO,
  TRAILER_HELLO_MS,
  TRAILER_PLAY,
  TRAILER_SOUND,
  trailerEmbed,
  trailerSound,
} from '@filmes/finder/trailer'
import { useTrailer } from '@filmes/finder/use-trailer'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Button } from './button'
import { cx } from './cx'
import type { HomeFilm } from './finder-home'

// The hero's trailer (#2971, map #2937, D6), over its picture and under the dark the words stand on. A file of its
// own, loaded only where a trailer may play: never on a phone.

type HeroTrailerProps = {
  film: HomeFilm
  /** She asked for it, so it starts at once. */
  asked: boolean
  /** It did not play: the still stays. */
  failed: () => void
  /** It plays by itself, so she can stop it here (WCAG 2.2.2); one she
   * asked for has its button beside Assistir. */
  stoppable?: boolean
  /** The dark over it. */
  children: ReactNode
}

type PlayerProps = Pick<
  HeroTrailerProps,
  'film' | 'asked' | 'failed' | 'children'
> & { loud: boolean; playing: () => void }

/** Every 16:9 frame covers the hero, whatever its shape. */
const COVER = { width: 'max(100cqw, 177.78cqh)' }

function Player({ film, asked, failed, loud, playing, children }: PlayerProps) {
  const frame = useRef<HTMLIFrameElement>(null)
  const { mounted, visible, hear } = useTrailer({
    asked,
    changed: (phase) => (phase === 'failed' ? failed() : playing()),
  })
  const tell = (message: string) => {
    const player = frame.current
    if (player)
      player.contentWindow?.postMessage(message, new URL(player.src).origin)
  }
  const heard = useEffectEvent(hear)
  const greet = useEffectEvent(() => TRAILER_HELLO.forEach(tell))
  useEffect(() => {
    if (!mounted) return
    const hello = setInterval(greet, TRAILER_HELLO_MS)
    const listen = ({ data, source }: MessageEvent) => {
      if (source !== frame.current?.contentWindow) return
      clearInterval(hello)
      heard(data)
    }
    addEventListener('message', listen)
    return () => {
      clearInterval(hello)
      removeEventListener('message', listen)
    }
  }, [mounted])
  const sound = useEffectEvent((on: boolean) => tell(trailerSound(on)))
  useEffect(() => {
    if (visible) sound(loud)
  }, [loud, visible])
  if (!mounted) return null
  return (
    <div
      aria-hidden="true"
      className={cx(
        'pointer-events-none absolute inset-0 -z-1 overflow-clip transition-opacity',
        !visible && 'opacity-0',
      )}
      style={{ containerType: 'size' }}
    >
      <iframe
        ref={frame}
        title={'Trailer de ' + film.title}
        src={trailerEmbed(film.trailer)!}
        tabIndex={-1}
        allow="autoplay; encrypted-media"
        referrerPolicy="strict-origin-when-cross-origin"
        className="absolute top-1/2 left-1/2 aspect-video -translate-x-1/2 -translate-y-1/2 border-0"
        style={COVER}
      />
      {children}
    </div>
  )
}

/** Plays while the hero is in view: out of it, or in a hidden tab, the
 * player leaves the page, and the still moment starts over on the way back.
 * Its buttons stand at the hero's foot from the first time it plays. */
export function HeroTrailer({ stoppable = false, ...props }: HeroTrailerProps) {
  const [box, setBox] = useState<Element | null>(null)
  const [seen, setSeen] = useState(false)
  const [state, set] = useState<'waiting' | 'playing' | 'stopped'>('waiting')
  /** It has played here: her button stays while the still is back. */
  const [played, play] = useState(false)
  /** She asked for it back: it does not wait for another still moment. */
  const [again, setAgain] = useState(false)
  const [loud, setLoud] = useState(false)
  useEffect(() => {
    if (!box) return
    let inside = false
    const look = () => {
      const now = inside && !document.hidden
      setSeen(now)
      if (now) return
      // Each time it comes back, it is without sound.
      setLoud(false)
      setAgain(false)
      set((was) => (was === 'stopped' ? was : 'waiting'))
    }
    const observer = new IntersectionObserver(
      (entries) => {
        // A busy page tells several changes in one call, the last one at the end.
        inside = entries.at(-1)!.intersectionRatio >= 0.4
        look()
      },
      { threshold: 0.4 },
    )
    observer.observe(box)
    document.addEventListener('visibilitychange', look)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', look)
    }
  }, [box])
  return (
    <>
      <div
        ref={setBox}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-1"
      />
      {seen && state !== 'stopped' && (
        <Player
          {...props}
          asked={props.asked || again}
          loud={loud}
          playing={() => {
            set('playing')
            play(true)
          }}
        />
      )}
      {played && (
        <div className="absolute right-4 bottom-4 flex gap-3">
          {stoppable && (
            <Button
              type="button"
              data-home-row={-1}
              onClick={() => {
                setLoud(false)
                setAgain(state === 'stopped')
                set(state === 'stopped' ? 'waiting' : 'stopped')
              }}
              variant="secondary"
              size="hero"
            >
              {state === 'stopped' ? TRAILER_PLAY.on : TRAILER_PLAY.off}
            </Button>
          )}
          {state === 'playing' && (
            <Button
              type="button"
              data-home-row={-1}
              onClick={() => setLoud(!loud)}
              variant="secondary"
              size="hero"
            >
              {loud ? TRAILER_SOUND.off : TRAILER_SOUND.on}
            </Button>
          )}
        </div>
      )}
    </>
  )
}
