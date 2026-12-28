import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import { STUDIO_LOGOS } from '../../../../packages/finder/story-studios'
import { StudioLogo } from './studio-logo'
import { dark, light } from './theme-decorators'

// A studio's logo (#4524): dark, light or in colour, on the same plate in both themes.

const meta = {
  title: 'Design system/Studio logo',
  component: StudioLogo,
  decorators: [dark],
  args: { name: 'Maré Filmes' },
} satisfies Meta<typeof StudioLogo>

export default meta

type Story = StoryObj<typeof meta>

export const Logos: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      {(['dark', 'light', 'color'] as const).map((tone) => (
        <div key={tone} className="w-28">
          <StudioLogo name={tone} logo={STUDIO_LOGOS[tone]} />
        </div>
      ))}
    </div>
  ),
}

/** The plate is the same on the light theme. */
export const LogosOnLight: Story = { ...Logos, decorators: [light] }

/** No logo, or one that does not come: the name. */
export const Name: Story = {
  render: ({ name }) => (
    <div className="flex w-28 flex-col gap-2">
      <StudioLogo name={name} />
      <StudioLogo name="Estúdio Quebrado" logo={STUDIO_LOGOS.broken} />
    </div>
  ),
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.queryByRole('img')).toBeNull())
    await expect(canvas.getAllByText('Estúdio Quebrado')[0]).toBeVisible()
  },
}
