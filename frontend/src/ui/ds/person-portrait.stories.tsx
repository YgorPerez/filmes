import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import farol from '../fixture-posters/tt9000101.svg?url'
import { PersonPortrait } from './person-portrait'

// Someone's portrait (#4525): the photo over her name and what she did.

const meta = {
  title: 'Design system/Person portrait',
  component: PersonPortrait,
  parameters: { axe: true, tapTargets: true },
  args: {
    name: 'Helena Prates',
    detail: 'Direção, Roteiro',
    photo: farol,
    href: '/nome/Q9000001',
  },
  decorators: [
    (Story) => (
      <div className="w-28">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof PersonPortrait>

export default meta

type Story = StoryObj<typeof meta>

/** The photo and the name are one way to her page. */
export const Portrait: Story = {
  play: async ({ canvas }) => {
    const link = canvas.getByRole('link', { name: 'Helena Prates' })
    await expect(link).toHaveAttribute('href', '/nome/Q9000001')
    await expect(link.querySelector('img')).toHaveAttribute('loading', 'lazy')
    await expect(canvas.getByText('Direção, Roteiro')).toBeVisible()
  },
}

/** No page of hers: only read. */
export const NoPage: Story = {
  args: { href: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole('link')).toBeNull()
    await expect(canvas.getByText('Helena Prates')).toBeVisible()
  },
}

/** The photo did not come: her initials, in the same room. */
export const BrokenPhoto: Story = {
  args: { photo: 'data:image/png;base64,AAAA' },
  play: async ({ canvas }) => {
    await waitFor(() => expect(canvas.getByText('HP')).toBeVisible())
    await expect(canvas.getByRole('link')).toHaveTextContent('Helena Prates')
  },
}
