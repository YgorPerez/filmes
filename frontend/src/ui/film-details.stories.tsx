import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { FilmViewDetails } from './film-details'
import { FILM_PAGE } from './screens/title-samples.fixture'

// The Ficha técnica of the title page (#2974), with its Elenco.

const { details } = FILM_PAGE

const meta = {
  title: 'Title page/Ficha',
  component: FilmViewDetails,
  decorators: [dark],
  args: { details },
} satisfies Meta<typeof FilmViewDetails>
export default meta
type Story = StoryObj<typeof meta>

export const Film: Story = {}

export const WithoutCast: Story = {
  args: { details: { ...details, cast: [], tags: [] } },
}

/** A series lists every director of its episodes. */
export const ManyDirectors: Story = {
  args: {
    details: {
      ...details,
      crew: {
        ...details.crew,
        director: Array.from({ length: 20 }, (_, n) => ({
          id: `Q90001${n}`,
          name: `Direção de Episódio ${n + 1}`,
        })),
      },
    },
  },
}
