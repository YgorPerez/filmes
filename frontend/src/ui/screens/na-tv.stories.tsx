import type { Meta, StoryObj } from '@storybook/react-vite'
import { TvGuidePage } from '../tv-guide-page'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/na-tv`, Finder na sua TV (#4021): the question, then the path of each
// kind of TV, as someone signed out reads them.

export default {
  title: 'Screens/Finder na sua TV',
  component: TvGuidePage,
  ...onScreen('/na-tv', 'none'),
  args: { owner: null },
} satisfies Meta<typeof TvGuidePage>
type Story = StoryObj<typeof TvGuidePage>

export const Web: Story = {}

/** A Dono's, with the way back to Sobre o Finder. */
export const SignedIn: Story = { args: { owner: STORY_OWNER } }

export const FireTv: Story = { args: { address: 'fire-tv' } }

export const FireOs: Story = { args: { address: 'fire-os' } }

export const VegaOs: Story = { args: { address: 'vega-os' } }

/** A Dono whose Casa has no debrid key may ask for the Chave do Finder
 * (#4022). */
export const VegaOsMayAsk: Story = {
  args: {
    owner: STORY_OWNER,
    address: 'vega-os',
    mayAsk: [{ household: 'casa-do-bruno', name: 'Casa do Bruno' }],
  },
}

export const AndroidTv: Story = { args: { address: 'android-tv' } }

/** With no "em teste" (#4028): a title was watched whole on one. */
export const AndroidTvProven: Story = {
  args: { address: 'android-tv', proven: ['android-tv'] },
}

export const SamsungLg: Story = { args: { address: 'samsung-lg' } }

export const Chromecast: Story = { args: { address: 'chromecast' } }

export const OtherTv: Story = { args: { address: 'outra' } }
