// Meu gosto's "Quem cuida de você": Iara, who claimed her Pessoa, kept by
// Bruno and Vera.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { KeepersFold } from './person-keepers'

const meta = {
  component: KeepersFold,
  parameters: { layout: 'padded' },
  args: {
    slug: 'iara',
    open: true,
    keepers: [
      { person: 'bruno', name: 'Bruno' },
      { person: 'vera', name: 'Vera' },
    ],
  },
} satisfies Meta<typeof KeepersFold>

export default meta

type Story = StoryObj<typeof meta>

export const TwoKeepers: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Bruno')).toBeVisible()
    await userEvent.click(canvas.getAllByText('Tirar')[0]!)
    await expect(
      canvas.getByRole('button', { name: 'Tirar Bruno' }),
    ).toBeVisible()
  },
}
