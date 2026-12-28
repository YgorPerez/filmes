import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import type { ReleasesPage } from '#/platform/open-releases'
import { STORY_SENDS } from '../card-marks.fixture'
import { FilmSheetHost } from '../gallery'
import { Releases } from '../shelf-page'
import { onScreen } from './screen.fixture'
import { SAMPLE_CARDS } from './title-samples.fixture'

// The Lançamentos (`/explorar?destaque=lancamentos`) on the site: films and
// shows together, or one kind alone (#4084). The phone's and the TV's are in
// `packages/finder/explore-chips.stories.tsx`.

type Item = ReleasesPage['items'][number]

const NETFLIX = { id: 8, name: 'Netflix', logo: null }

const release = (i: number, item: Partial<Item>): Item => {
  const card = SAMPLE_CARDS[i]!
  const kind = item.kind ?? 'film'
  return {
    tmdbId: i + 1,
    filmId: card.id,
    kind,
    where: 'cinema',
    title: card.title,
    originalTitle: null,
    popularity: 100 - i,
    date: '2026-11-12',
    poster: card.poster ?? null,
    predicted: null,
    confidence: null,
    safe: null,
    genres: ['Drama'],
    film: {
      id: card.id,
      title: card.title,
      secondTitle: item.secondTitle,
      poster: card.poster,
      predicted: card.predicted,
      ...(kind !== 'film' && { kind: 'show' }),
    },
    ...item,
  }
}

const FILMS = [
  release(0, {
    originalTitle: 'The Sand Lighthouse',
    secondTitle: 'The Sand Lighthouse',
  }),
  release(2, {}),
  release(3, { date: '2026-12-24' }),
]
const SHOWS = [
  release(1, { kind: 'show', where: NETFLIX, date: '2026-11-15' }),
  release(4, { kind: 'show', where: null, date: '2027-01-08' }),
]

/** A new season of a show (#4085). */
const SEASON = release(5, {
  kind: 'season',
  season: 4,
  where: NETFLIX,
  date: '2026-11-18',
})

const page = (items: readonly Item[]): ReleasesPage => ({
  today: '2026-11-20',
  items,
  warnings: [],
  genres: ['Drama'],
  services: [NETFLIX],
})

const heading = (canvas: HTMLElement, name: string) =>
  within(canvas).findByRole('region', { name })

export default {
  title: 'Screens/Lançamentos',
  component: Releases,
  ...onScreen('/explorar'),
  args: { page: page([...FILMS, ...SHOWS]), onSearch: fn() },
  render: (args) => (
    <FilmSheetHost sends={STORY_SENDS}>
      <Releases {...args} />
    </FilmSheetHost>
  ),
} satisfies Meta<typeof Releases>

type Story = StoryObj<typeof Releases>

/** Every kind: each cover says the cinema, the service, or that it is a
 * show TMDB names no service for. */
export const Web: Story = {
  play: async ({ canvasElement }) => {
    const opened = within(await heading(canvasElement, 'Já estreou'))
    await expect(opened.getByText('Netflix')).toBeVisible()
    await expect(opened.getAllByText('Cinema')).toHaveLength(2)
    const coming = within(await heading(canvasElement, 'Chegando'))
    await expect(coming.getByText('Série')).toBeVisible()
  },
}

/** A season's cover says which it is, and opens the show at it. */
export const NewSeason: Story = {
  args: { page: page([SEASON, ...SHOWS]), search: { tipo: 'serie' } },
  play: async ({ canvasElement }) => {
    const opened = within(await heading(canvasElement, 'Já estreou'))
    await expect(
      opened.getByRole('link', { name: /Temporada 4$/ }),
    ).toHaveAttribute('href', expect.stringMatching(/\?temporada=4$/))
  },
}

/** Films alone are in the cinemas. */
export const FilmsAlone: Story = {
  args: { page: page(FILMS), search: { tipo: 'filme' } },
  play: async ({ canvasElement }) => {
    await expect(await heading(canvasElement, 'Nos cinemas')).toBeVisible()
  },
}

/** No Anime opens in the window. */
export const NoneOfTheKind: Story = {
  args: { page: page([]), search: { tipo: 'anime' } },
}
