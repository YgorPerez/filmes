import type { Meta, StoryObj } from '@storybook/react-vite'
import { FILMS } from '../../../packages/finder/story-films'
import { shelfCardWidth } from '../../../packages/finder/viewport'
import { FinderCard } from './ds/finder-card'
import { dark } from './ds/theme-decorators'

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
