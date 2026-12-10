// The preview of an elo weight on Como o app escolhe (#544, #1300): what
// the chosen step does to her solo top 10, before "Salvar".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { LinkWeightPreviewPanel } from './link-weight-preview'
import { LINK_WEIGHT_PREVIEW as COPY } from './link-weight-preview.copy'
import { CAST_NONE, NO_CHANGE } from './link-weight-preview.fixture'

const meta = {
  component: LinkWeightPreviewPanel,
  args: {
    preview: CAST_NONE,
    stepLabel: 'Não conta',
    onSave: fn(),
    onCancel: fn(),
  },
} satisfies Meta<typeof LinkWeightPreviewPanel>

export default meta

type Story = StoryObj<typeof meta>

export const FilmsInAndOut: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('heading', { name: COPY.now })).toBeVisible()
    await expect(
      canvas.getByRole('heading', { name: 'Com Não conta' }),
    ).toBeVisible()
    await expect(canvas.getByText(/Voo Noturno/u)).toHaveTextContent('sai')
    await expect(canvas.getByText(/A Casa das Marés/u)).toHaveTextContent(
      'entra',
    )
    await userEvent.click(canvas.getByRole('button', { name: COPY.cancel }))
    await expect(args.onCancel).toHaveBeenCalledOnce()
    await expect(args.onSave).not.toHaveBeenCalled()
  },
}

/** Nothing moves: one line, and no lists. */
export const NothingChanges: Story = {
  args: { preview: NO_CHANGE },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(COPY.same)).toBeVisible()
    await expect(canvas.queryByRole('heading', { name: COPY.now })).toBeNull()
  },
}

export const Loading: Story = {
  args: { preview: 'loading' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      COPY.loading,
    )
  },
}

/** The engine failed: it says so, and "Salvar" still saves. */
export const Failed: Story = {
  args: { preview: null },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(COPY.failed)).toBeVisible()
    await userEvent.click(canvas.getByRole('button', { name: COPY.save }))
    await expect(args.onSave).toHaveBeenCalledOnce()
  },
}
