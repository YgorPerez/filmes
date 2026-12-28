import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
import { StarRow } from './star-row'
import { dark } from './theme-decorators'

const meta = {
  title: 'Design system/StarRow',
  component: StarRow,
  decorators: [dark],
  parameters: { axe: true },
  args: { rating: 7 },
} satisfies Meta<typeof StarRow>
export default meta
type Story = StoryObj<typeof meta>

/** Three and a half, said in words. */
export const Half: Story = {
  play: async ({ canvas }) => {
    await expect(
      canvas.getByRole('img', { name: '3,5 de 5 estrelas' }),
    ).toBeVisible()
  },
}

export const All: Story = {
  render: () => (
    <div className="flex flex-col gap-2">
      {[1, 4, 7, 10].map((rating) => (
        <StarRow key={rating} rating={rating} />
      ))}
    </div>
  ),
}
