// The trailer inside the open card of the TV's Início (#3956): over its
// picture and under its title, once she has rested on it. It ends as the
// remote goes to another card or to the menu, as the player opens, and on the
// page she left, which stays drawn while it dissolves (#3958).
import { use, useCallback, useEffect, useSyncExternalStore } from 'react'
import {
  TrailerPicture,
  useHeroTrailer,
  type TrailerSwitch,
} from './hero-trailer'
import { restsOn, type HomePlace } from './home-place'
import { LeavingContext } from './page-modal'
import type { Film } from './screens'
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
  const trailer = useHeroTrailer(film, true)
  useEffect(() => trailers.say(film.id, trailer), [trailers, film.id, trailer])
  const here = useSyncExternalStore(
    place.onStep,
    useCallback(() => place.isOn(film.id), [place, film.id]),
  )
  const left = use(LeavingContext)
  if (!trailer.film || !here || left) return null
  return (
    <TrailerPicture
      film={trailer.film}
      loud={false}
      rested={(done, ms) => restsOn(place, film.id, ms, done)}
      started={trailer.started}
      className="absolute inset-0"
    >
      <FootShade />
    </TrailerPicture>
  )
}
