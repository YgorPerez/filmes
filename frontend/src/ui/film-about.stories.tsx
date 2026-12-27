import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import {
  FilmCollections,
  FilmLinks,
  FilmPrizes,
  FilmSynopsis,
  FilmViewWatch,
} from './film-about'
import milagres from './fixture-posters/tt9000601.svg?url'
import { FILM_PAGE } from './screens/title-samples.fixture'

// What the title is (#2974): the synopsis, Onde assistir, its collections,
// the prizes, the critics and the links out.

const meta = {
  title: 'Title page/About',
  component: FilmSynopsis,
  decorators: [dark],
  args: { page: FILM_PAGE },
} satisfies Meta<typeof FilmSynopsis>
export default meta
type Story = StoryObj<typeof meta>

export const Synopsis: Story = {}

/** Over 300 letters, the rest opens in place. */
export const LongSynopsis: Story = {
  args: {
    page: {
      ...FILM_PAGE,
      synopsis: Array.from({ length: 4 }, () => FILM_PAGE.synopsis).join(' '),
    },
  },
}

export const WhereToWatch: Story = {
  render: () => (
    <FilmViewWatch
      providers={{
        checkedOn: '2026-11-18',
        link: 'https://www.themoviedb.org/movie/1/watch?locale=BR',
        flatrate: [{ id: 8, name: 'Netflix', logo: null }],
        free: [],
        ads: [],
        rent: [{ id: 2, name: 'Apple TV', logo: null }],
        buy: [],
      }}
    />
  ),
}

export const WhereToWatchUnknown: Story = {
  render: () => <FilmViewWatch providers={null} />,
}

export const PrizesAndCritics: Story = {
  render: () => <FilmPrizes page={FILM_PAGE} />,
}

export const Collections: Story = {
  render: () => (
    <FilmCollections
      page={{
        ...FILM_PAGE,
        series: [
          {
            id: 'Q9000301',
            name: 'Trilogia da Maré',
            films: [
              {
                id: 'tt9000101',
                title: FILM_PAGE.title,
                year: 2012,
                current: true,
              },
              {
                id: 'tt9000601',
                title: 'Milagres de Domingo',
                year: 2019,
                current: false,
              },
            ],
          },
        ],
      }}
      related={[
        {
          heading: 'Série: Trilogia da Maré',
          films: [
            { id: 'tt9000601', title: 'Milagres de Domingo', poster: milagres },
          ],
        },
      ]}
    />
  ),
}

export const Links: Story = {
  render: () => (
    <FilmLinks
      film={FILM_PAGE.id}
      trailer="https://www.youtube.com/watch?v=abc"
    />
  ),
}
