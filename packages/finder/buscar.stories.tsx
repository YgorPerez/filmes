import { Text } from 'react-native'
import { label } from './access'
import { CardMenu } from './card-menu'
import { withProgress } from './home'
import { ScreenFrame } from './story-screen'
import { framed, tv } from './story-rooms'
import { FILM, SHELF, SHOW } from './story-titles'
import { FILMS } from './story-films'
import { TitleSearch } from './title-search'
import { searchScope } from './tv-title-search'
import { TvSearch } from './tv-search'

// Buscar on the TV (#2723, path `/buscar`): the live search the rail's
// Buscar opens, as `explore-screen.tsx` draws it for a search
// with no filters. The Finder's keyboard on the left, what she typed over
// it, and the titles that match on the right, each with its menu. Only the
// TV has this page: the phone searches in Explorar's field (Screens/Explorar).

export default {
  title: 'Screens/Buscar',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

const QUERY = 'farol'

const FOUND = [FILM, SHOW, ...FILMS.slice(1, 3)].map((film) =>
  withProgress(film, SHELF.unfinished ?? []),
)

function Buscar() {
  return (
    // A page that scrolls on its own, as `framed` leaves the TV's Buscar.
    <ScreenFrame television tab="search" scrolls={false}>
      <TitleSearch value={QUERY} change={press} submit={press}>
        {(field) => (
          <TvSearch
            field={field}
            films={FOUND}
            open={press}
            menu={(film, result) => (
              <CardMenu
                film={film}
                row="explore"
                tv
                inline
                select={press}
                resume={press}
              >
                {result}
              </CardMenu>
            )}
          >
            <Text className={label}>{searchScope(QUERY)}</Text>
          </TvSearch>
        )}
      </TitleSearch>
    </ScreenFrame>
  )
}

export const TV = { ...tv, render: () => <Buscar /> }
