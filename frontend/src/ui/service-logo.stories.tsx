// A streaming service's logo (#938): TMDB's image, or the service's
// initials when there is none or it fails to load.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import netflix from './fixture-posters/logo-netflix.svg?url'
import { ServiceLogo } from './service-logo'

const meta = {
  component: ServiceLogo,
  args: { name: 'Netflix', logo: netflix },
} satisfies Meta<typeof ServiceLogo>

export default meta

type Story = StoryObj<typeof meta>

export const Logo: Story = {}

/** TMDB has no logo: the initials, with the name for a screen reader. */
export const NoLogo: Story = {
  args: { name: 'WOW Presents Plus', logo: null, labelled: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('img', { name: 'WOW Presents Plus' }),
    ).toHaveAttribute('data-initials', 'WP')
  },
}

/** The logo does not load (the fixture's made-up paths): the initials
 * take its place, never a broken image. */
export const Broken: Story = {
  args: {
    name: 'Amazon Prime Video',
    logo: '/logo-que-nao-existe.png',
    labelled: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await waitFor(() =>
      expect(
        canvas.getByRole('img', { name: 'Amazon Prime Video' }),
      ).toHaveAttribute('data-initials', 'AP'),
    )
    await expect(canvasElement.querySelector('img')).toBeNull()
  },
}
