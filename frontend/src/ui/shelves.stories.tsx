// The home's Prateleiras (#654): the rows, while they load, and none.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Shelves, ShelvesLoading } from './shelves'
import { SHELVES_DATA } from './shelves.fixture'

const meta = {
  component: Shelves,
  args: { shelves: SHELVES_DATA },
} satisfies Meta<typeof Shelves>

export default meta

type Story = StoryObj<typeof meta>

export const Rows: Story = {
  play: async ({ canvasElement }) => {
    const forYou = within(canvasElement).getByRole('region', {
      name: 'Para você',
    })
    await expect(
      within(forYou).getByRole('link', { name: /Pequenos Milagres/ }),
    ).toHaveAttribute('href', '/filme/tt9000601')
  },
}

export const Loading: Story = {
  render: () => <ShelvesLoading />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toBeVisible()
  },
}

export const Empty: Story = {
  args: { shelves: { hidden: false, shelves: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('region')).toBeNull()
  },
}

export const FewRatings: Story = {
  args: { shelves: { hidden: true, shelves: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('region')).toBeNull()
  },
}
