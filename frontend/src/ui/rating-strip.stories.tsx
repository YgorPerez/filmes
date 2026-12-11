// The 1–10 strip of the rating mode (#569), with a Nota and without.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { RatingStrip } from './rating-strip'

const meta = {
  component: RatingStrip,
  args: {
    title: 'Pequenos Milagres',
    onRate: fn(),
    onSkip: fn(),
    onClose: fn(),
  },
} satisfies Meta<typeof RatingStrip>

export default meta

type Story = StoryObj<typeof meta>

/** A dialog named by its heading, "Nota de" and the film (#1600); the
 * digits rate: 0 is 10. */
export const Open: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement)
    const heading = page.getByRole('heading', {
      name: 'Nota de Pequenos Milagres',
    })
    await expect(
      page.getByRole('dialog', { name: 'Nota de Pequenos Milagres' }),
    ).toHaveAttribute('aria-labelledby', heading.id)
    await userEvent.keyboard('0')
    await expect(args.onRate).toHaveBeenCalledWith(10)
  },
}

/** The film had an 8 in the draft. */
export const Rated: Story = {
  args: { value: 8 },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Nota 8' }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}
