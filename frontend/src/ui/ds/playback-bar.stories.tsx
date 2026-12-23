import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PlaybackBar } from './playback-bar'

const meta = {
  title: 'Design system/PlaybackBar',
  component: PlaybackBar,
  args: { fraction: 0.4 },
  decorators: [
    (Story) => (
      <div className="relative aspect-video w-80 overflow-hidden rounded-md bg-sunken">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PlaybackBar>

export default meta

/** Over the foot of a picture, how far she got in it. */
export const Partway: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('assistido 40%')).toBeDefined()
  },
}
