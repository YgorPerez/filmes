// The Session link's "Quer um lembrete amanhã" (#583): the question, the
// wait after "Quero", a failure, and done.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { PushOfferPanel } from './push-offer'
import { PUSH_OFFER as COPY } from './push-offer.copy'

const meta = {
  component: PushOfferPanel,
  args: { state: 'ask', failure: null, onYes: fn(), onLater: fn() },
} satisfies Meta<typeof PushOfferPanel>

export default meta

type Story = StoryObj<typeof meta>

export const Ask: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: COPY.yes }))
    await expect(args.onYes).toHaveBeenCalledOnce()
    await userEvent.click(canvas.getByRole('button', { name: COPY.later }))
    await expect(args.onLater).toHaveBeenCalledOnce()
  },
}

export const Busy: Story = {
  args: { state: 'busy' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: COPY.busy }),
    ).toBeDisabled()
  },
}

export const Failed: Story = {
  args: { failure: 'failed' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      COPY.failure.failed,
    )
  },
}

export const Done: Story = {
  args: { state: 'done' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      COPY.done,
    )
  },
}
