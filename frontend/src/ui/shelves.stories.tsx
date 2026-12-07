// The home's Prateleiras (#654): the rows, while they load, none that came,
// and the line of a Dono with few Notas (#1042).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Shelves, ShelvesLoading } from './shelves'
import { SHELVES } from './shelves.copy'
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
    await expect(within(canvasElement).getByText(SHELVES.none)).toBeVisible()
  },
}

export const FewRatings: Story = {
  args: {
    shelves: { hidden: true, shelves: [] },
    goal: { ratings: 11, needed: 20 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(SHELVES.few(11, 20))).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: SHELVES.rate }),
    ).toHaveAttribute('href', '/meu-gosto/notas')
  },
}
