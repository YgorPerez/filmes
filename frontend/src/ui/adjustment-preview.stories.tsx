// The preview of an Ajuste on the Pessoa page (#544): what the tapped level
// does to her solo top 10, before "Salvar".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, within } from 'storybook/test'
import { AdjustmentPreviewPanel } from './adjustment-preview'
import { CAST_NONE, NO_CHANGE } from './adjustment-preview.fixture'

const meta = {
  component: AdjustmentPreviewPanel,
  args: {
    preview: CAST_NONE,
    levelLabel: 'nada',
    onSave: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof AdjustmentPreviewPanel>

export default meta

type Story = StoryObj<typeof meta>

export const FilmsInAndOut: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(/Voo Noturno/u)).toHaveTextContent('sai')
    await expect(canvas.getByText(/A Casa das Marés/u)).toHaveTextContent(
      'entra',
    )
  },
}

export const NothingChanges: Story = { args: { preview: NO_CHANGE } }

export const Loading: Story = { args: { preview: 'loading' } }

export const Failed: Story = { args: { preview: null } }
