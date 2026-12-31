// The trailer on the TV (#2971, map #2937, D6), at the top of a title's page
// and in Início's open card (`card-trailer.tsx`, #3956), the site's
// `ds/hero-trailer.tsx`: over the picture and under the dark, muted, after a
// still moment, and gone while the player or another app is in front. The
// remote never lands on it: on Início, the card's sheet stops it (#3421). The
// phone has none.
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { AppState, View } from 'react-native'
import { FinderDevice, TrailerView } from './device'
import { trailerAffordable, trailerStart } from './home'
import { listeners } from './listeners'
import type { Film } from './screens'
import { trailerPage } from './trailer'
import { useStill } from './use-still'
import { useTrailer, type Wait } from './use-trailer'

/** Android's `isLowRamDevice`. */
const { lowMemory } = FinderDevice as { lowMemory?: boolean }

/** How many screens with a player of their own stand over the page. */
const over = { screens: 0 }
const cover = listeners()
const covered = () => over.screens > 0

/** Stops the page's trailer while this is on the screen: a video of the title
 * (#4521). */
export function useTrailerCover() {
  useEffect(() => {
    over.screens += 1
    cover.tell()
    return () => {
      over.screens -= 1
      cover.tell()
    }
  }, [])
}

/** The trailer of a title on the TV, and its sound. */
export function useHeroTrailer(film: Film, tv: boolean) {
  const affords = { lowMemory, reducedMotion: useStill() }
  const [stage, setStage] = useState(() => ({
    front: AppState.currentState === 'active',
    left: false,
  }))
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) =>
      setStage({ front: state === 'active', left: false }),
    )
    return () => listener.remove()
  }, [])
  const [state, set] = useState({ film: '', loud: false, stopped: false })
  const plays = tv && trailerStart(film.trailer, affords) === 'itself'
  const played = plays && state.film === film.id
  const stopped = played && state.stopped
  const under = useSyncExternalStore(cover.listen, covered)
  const showing = plays && stage.front && !stage.left && !stopped && !under
  return {
    /** The film to play now. */
    film: showing ? film : undefined,
    /** One she rests on would play, and this title came with none (#4004). */
    wanted:
      tv &&
      !film.trailer &&
      stage.front &&
      !stage.left &&
      trailerAffordable(affords),
    loud: played && showing && state.loud,
    /** Each time it comes into view, the sound is off again. */
    started: () => set({ film: film.id, loud: false, stopped: false }),
    /** She chose the title: it stops before the player, or the terms a
     * first play asks, stands over it, until she is back from the player. */
    leave: () => setStage((now) => ({ ...now, left: true })),
    /** Hers to turn on once it has played. It stays while the title does:
     * the remote may be on it when the trailer stops. */
    sound:
      played && !stopped
        ? () => set({ film: film.id, loud: !state.loud, stopped: false })
        : undefined,
    stopped,
    /** Hers to stop it, the still back in its place, and to have it again
     * (WCAG 2.2.2, #2947). */
    stop: played
      ? () => set({ film: film.id, loud: false, stopped: !stopped })
      : undefined,
  }
}

type HeroTrailer = ReturnType<typeof useHeroTrailer>

/** What the trailer in Início's open card (`card-trailer.tsx`, #3956) says to
 * the sheets of its cards (#3421). */
export function trailerSwitch(
  /** The trailer of a title that came with none (#4004). */
  find?: (film: string) => Promise<string | undefined>,
) {
  let now: { id: string; trailer: HeroTrailer } | undefined
  const { listen, tell } = listeners()
  return {
    find,
    now: () => now,
    say: (id: string, trailer: HeroTrailer) => {
      now = { id, trailer }
      tell()
    },
    listen,
  }
}

export type TrailerSwitch = ReturnType<typeof trailerSwitch>

const silent = () => () => undefined
const nothing = () => undefined

/** What the sheet of `film` can do with the trailer on the page: none unless
 * it is that title's and has played. */
export function useTrailerOf(film: string, from?: TrailerSwitch) {
  const hero = useSyncExternalStore(
    from?.listen ?? silent,
    from?.now ?? nothing,
  )
  if (hero?.id !== film || !hero.trailer.stop) return
  return { stopped: hero.trailer.stopped, toggle: hero.trailer.stop }
}

/** The player, unseen until it plays. No web view before the still moment is
 * over: making the first one holds the TV's screen for some 0.2 s (#3481). */
export function TrailerPicture({
  film,
  loud,
  rested,
  started,
  className,
  children,
}: {
  film: Film
  loud: boolean
  /** Waits for the still moment; none, it counts from the start. */
  rested?: Wait
  started: () => void
  /** Where the picture under it goes. */
  className: string
  /** The dark over it. */
  children: ReactNode
}) {
  const { mounted, visible, hear } = useTrailer({
    rested,
    changed: (phase) => phase === 'playing' && started(),
  })
  const page = mounted && trailerPage(film.trailer)
  if (!page) return null
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      className={className}
      style={{ opacity: visible ? 1 : 0, pointerEvents: 'none' }}
    >
      <TrailerView
        style={{ flex: 1 }}
        page={page}
        sound={loud}
        endsAway
        onSaid={(event) => hear(event.nativeEvent.message)}
      />
      {children}
    </View>
  )
}
