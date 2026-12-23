import type { Meta, StoryObj } from '@storybook/react-vite'
import { evenCards } from '../../../packages/finder/story-cards'
import { FILMS, FULL_SHELF } from '../../../packages/finder/story-films'
import { shelfCardWidth } from '../../../packages/finder/viewport'
import { FinderCard } from './ds/finder-card'
import { ShelfItem, ShelfRow } from './ds/shelf-row'
import { dark } from './ds/theme-decorators'
import { FilmCard } from './home'

// The web's FinderCard as the Web story of the TitleCard entry (#2771): the
// same titles as the phone's and the TV's stories in
// `packages/finder/title-card.stories.tsx`, at the phone shelf's width, so
// the three sit side by side.

export default {
  title: 'Screens/TitleCard',
  component: FinderCard,
  decorators: [dark],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof FinderCard>

export const Web: StoryObj<typeof FinderCard> = {
  render: () => (
    <ul className="flex flex-wrap gap-3 p-4">
      {FILMS.map((film, index) => (
        <li key={film.id} style={{ width: shelfCardWidth(412, false) }}>
          <FinderCard
            film={{ ...film, kind: film.kind ?? 'film' }}
            seal={index ? undefined : 'Escolha do app'}
          />
        </li>
      ))}
    </ul>
  ),
}

const HELD = FULL_SHELF.map((film) => ({ ...film, kind: film.kind ?? 'film' }))

/** Two shelves of every kind of card, with the ⋯ (#2940). */
export const WebShelf: StoryObj<typeof FinderCard> = {
  render: () => (
    <div className="flex flex-col gap-section px-gutter py-4">
      {[
        { title: 'Para você', films: HELD },
        { title: 'Para uma noite leve', films: HELD.toReversed() },
      ].map(({ title, films }) => (
        <ShelfRow key={title} title={title}>
          {films.map((film) => (
            <ShelfItem key={film.id}>
              <FilmCard film={film} priority={false} heading="h3" />
            </ShelfItem>
          ))}
        </ShelfRow>
      ))}
    </div>
  ),
  play: ({ canvasElement }) => evenCards(canvasElement, 'a[href^="/filme/"]'),
}

/** Three to a line on a phone, the narrowest a card gets (D14). */
export const WebGridOfThree: StoryObj<typeof FinderCard> = {
  render: () => (
    <ul className="grid max-w-[412px] grid-cols-3 gap-x-3 gap-y-5 p-4">
      {HELD.map((film) => (
        <li key={film.id}>
          <FilmCard film={film} priority={false} heading="h3" />
        </li>
      ))}
    </ul>
  ),
  play: ({ canvasElement }) => evenCards(canvasElement, 'a[href^="/filme/"]'),
}
