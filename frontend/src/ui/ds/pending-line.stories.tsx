// A line that waits (#995): its shape on screen, its words for the reader.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { PendingLine } from './pending-line'

const meta = {
  component: PendingLine,
  args: { label: 'Carregando mais filmes…' },
  render: (args) => (
    <p role="status" className="text-meta text-ink-2">
      <PendingLine {...args} />
    </p>
  ),
} satisfies Meta<typeof PendingLine>

export default meta

type Story = StoryObj<typeof meta>

export const InAStatus: Story = {
  play: async ({ canvasElement }) => {
    const status = within(canvasElement).getByRole('status')
    await expect(status.textContent).toBe('Carregando mais filmes…')
  },
}

export const Wide: Story = { args: { width: '14rem' } }
