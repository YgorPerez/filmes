// A title on the page of a studio, a country, a language (#3818) or a person (#4518): the poster, and the card's menu.
import { Choice } from './access'
import { device } from './app-device'
import type { ShelfScreen } from './app-screens'
import { shelfPlay } from './app-viewing'
import { CardMenu } from './card-menu'
import { TitleCard } from './cinema'
import { cardLabel, withProgress } from './home'
import type { Film } from './screens'
import type { Pages } from './use-app'

/** Draws a card. `shell`, whose shelves say what she has not finished and who
 * watches. */
export function pageCards({
  app,
  shell,
  posters,
  open,
}: {
  app: Pick<Pages['facet'], 'household' | 'marks' | 'playback' | 'watch'>
  shell: ShelfScreen
  posters: { cardWidth: number; posters: boolean }
  open: (film: Film) => void
}) {
  const { marks } = app
  const { attendees, view } = shelfPlay(app, shell)
  const unfinished = shell.shelf.unfinished ?? []
  /** `lands`: the TV's focus goes to it as the page opens. */
  return (item: Film, lands = false) => {
    const film = withProgress(marks?.film(item) ?? item, unfinished)
    const { episode } = unfinished.find((each) => each.id === film.id) ?? {}
    return (
      <CardMenu
        key={film.id}
        film={film}
        row="facet"
        marks={marks}
        tv={device.television}
        dots={!posters.posters}
        select={() => open(film)}
        resume={() => view(film.id, episode, attendees, film)}
      >
        {(hold) => (
          <Choice
            {...hold}
            accessibilityLabel={cardLabel(film)}
            card
            preferred={lands}
            width={posters.cardWidth}
            onPress={() => open(film)}
          >
            <TitleCard caption={!posters.posters} lettering film={film} />
          </Choice>
        )}
      </CardMenu>
    )
  }
}
