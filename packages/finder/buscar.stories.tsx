import { Text } from 'react-native'
import { label } from './access'
import { CardMenu } from './card-menu'
import { withProgress } from './home'
import { onScreen, uncut } from './story-fit'
import { menuOver } from './story-menu'
import { ScreenFrame } from './story-screen'
import { holdOk } from './story-press'
import { framed, framedLargeText, tv } from './story-rooms'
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

/** Ordinary titles with every fact a result has, one of them of two lines. */
const FULL = [
  {
    ...FILM,
    title: 'O Farol de Areia e a Última Noite de Verão na Ilha dos Afogados',
    secondTitle: 'The Sand Lighthouse and the Last Night of Summer',
  },
  {
    ...SHOW,
    secondTitle: 'The Quiet Village at the End of the World',
    predicted: { value: 9, confidence: 0.7 },
    imdbRating: 9.5,
  },
]

function Buscar({ films = FOUND }: { films?: typeof FOUND }) {
  return (
    // A page that scrolls on its own, as `framed` leaves the TV's Buscar.
    <ScreenFrame television tab="search" scrolls={false}>
      <TitleSearch value={QUERY} change={press} submit={press}>
        {(field) => (
          <TvSearch
            field={field}
            films={films}
            open={press}
            menu={(film, result) => (
              <CardMenu
                film={film}
                row="explore"
                tv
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

/** No result has a ⋯ (#3423): OK held on it opens the same sheet. */
export const TV = {
  ...tv,
  render: () => <Buscar />,
  play: ({ canvasElement }: { canvasElement: HTMLElement }) => {
    if (canvasElement.querySelector('[aria-label^="Opções: "]'))
      throw new Error('A result has a ⋯')
  },
}

export const TVHeld = {
  ...tv,
  render: () => <Buscar />,
  play: ({ canvasElement }: { canvasElement: HTMLElement }) =>
    holdOk(canvasElement.querySelector('[data-testid="search/first"]')!),
}

export const TVMenuOver = {
  ...tv,
  render: () => <Buscar />,
  play: menuOver('Buscar'),
}

type Room = { canvasElement: HTMLElement }

/** The keyboard whole on the screen, at the size it has, and the results in
 * the rest of it, with nothing of theirs cut (#3553). */
const fits = ({ canvasElement }: Room) => {
  const keys = canvasElement.querySelectorAll('[data-testid^="keyboard/"]')
  const results = canvasElement.querySelectorAll('[data-testid^="search/"]')
  if (!keys.length || !results.length) throw new Error('No keys or no results')
  onScreen([...keys, ...results])
  for (const result of results) uncut(result)
  for (const key of keys) uncut(key.parentElement!)
}

export const TVFacts = {
  ...tv,
  render: () => <Buscar films={FULL} />,
  play: (room: Room) => {
    fits(room)
    for (const film of FULL)
      if (!room.canvasElement.textContent?.includes(film.secondTitle))
        throw new Error('A second name is missing')
    // On one line: the first fact and the last.
    for (const result of room.canvasElement.querySelectorAll(
      '[data-testid^="search/"]',
    )) {
      const at = (words: string) =>
        [...result.querySelectorAll('[dir="auto"]')]
          .find((piece) => piece.textContent.includes(words))!
          .getBoundingClientRect().bottom
      if (Math.abs(at('20') - at('IMDb')) > 2)
        throw new Error('The facts take two lines')
    }
  },
}

/** The system's font at its largest. */
export const TVLargeText = {
  ...tv,
  decorators: [framedLargeText],
  render: () => <Buscar films={FULL.slice(0, 1)} />,
  play: fits,
}
