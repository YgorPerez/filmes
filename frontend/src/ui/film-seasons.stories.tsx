import type { Meta, StoryObj } from '@storybook/react-vite'
import { dark } from './ds/theme-decorators'
import { ShowSeasons } from './film-seasons'
import { playable, SHOW_PAGE } from './screens/title-samples.fixture'
import { useShowControls } from './show-controls'
import type { FilmPage } from '@filmes/engine'

// The seasons of a Série de TV on its page (#2974): where she is, the season
// she reads and its episodes, each with what plays or marks it.

function Seasons({ page }: { page: FilmPage }) {
  const show = useShowControls([], () => undefined)
  return <ShowSeasons show={show} page={page} />
}

const meta = {
  title: 'Title page/Seasons',
  component: Seasons,
  decorators: [dark],
  args: { page: SHOW_PAGE },
} satisfies Meta<typeof Seasons>
export default meta
type Story = StoryObj<typeof meta>

export const HalfWay: Story = {}

/** Her Casa plays every episode. */
export const Playable: Story = { args: { page: playable(SHOW_PAGE) } }

export const Visitor: Story = { args: { page: { ...SHOW_PAGE, viewer: null } } }

/** The Catálogo has no episode of it. */
export const WithoutEpisodes: Story = {
  args: { page: { ...SHOW_PAGE, seasons: [] } },
}
