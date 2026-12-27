// The trailer inside the open card of the TV's Início (#3956): over its
// picture and under its title, once she has rested on it. A title that came
// with none has it asked for at the end of that rest (#4004). It ends as the
// remote goes to another card or to the menu, as the player opens, and on the
// page she left, which stays drawn while it dissolves (#3958).
import {
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import {
  TrailerPicture,
  useHeroTrailer,
  type TrailerSwitch,
} from './hero-trailer'
import { restsOn, restsUntil, type HomePlace } from './home-place'
import { LeavingContext } from './page-modal'
import type { Film } from './screens'
import { TRAILER_STILL_MS } from './trailer'
import { FootShade } from './wide-card'

export function CardTrailer({
  film,
  place,
  trailers,
}: {
  film: Film
  place: HomePlace
  /** Where the card's sheet finds it. */
  trailers: TrailerSwitch
}) {
  const [found, setFound] = useState<string>()
  // The rest that brought it is the still moment of its first play.
  const rested = useRef(false)
  const trailer = useHeroTrailer(
    { ...film, trailer: film.trailer ?? found },
    true,
  )
  useEffect(() => trailers.say(film.id, trailer), [trailers, film.id, trailer])
  const here = useSyncExternalStore(
    place.onStep,
    useCallback(() => place.isOn(film.id), [place, film.id]),
  )
  const left = use(LeavingContext)
  const { find } = trailers
  const asks = trailer.wanted && !left && !!find
  useEffect(() => {
    if (!asks) return
    return restsUntil(place, film.id, TRAILER_STILL_MS, {
      find: () => find(film.id),
      found: (came) => {
        rested.current = true
        setFound(came)
      },
    })
  }, [asks, find, place, film.id])
  if (!trailer.film || !here || left) return null
  return (
    <TrailerPicture
      film={trailer.film}
      loud={false}
      rested={(done, ms) => {
        const wait = rested.current ? 0 : ms
        rested.current = false
        return restsOn(place, film.id, wait, done)
      }}
      started={trailer.started}
      className="absolute inset-0"
    >
      <FootShade />
    </TrailerPicture>
  )
}
