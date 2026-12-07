// Só o que temos on the forms (#500): with a Casa's services named under
// the chip, or, with no Casa, the picker that opens while the chip is on.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { FROM_HOUSEHOLD, TO_PICK } from './only-ours.fixture'
import { OnlyOurs } from './only-ours'

const meta = {
  component: OnlyOurs,
  args: { choice: FROM_HOUSEHOLD },
  decorators: [
    (Story) => (
      <form>
        <Story />
      </form>
    ),
  ],
} satisfies Meta<typeof OnlyOurs>

export default meta

type Story = StoryObj<typeof meta>

/** A Casa with services: the line names them, the chip is off. */
export const FromHousehold: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const chip = canvas.getByRole('checkbox', { name: 'Só o que temos' })
    await expect(chip).not.toBeChecked()
    await expect(
      canvas.getByText('Netflix e Max, da Casa do Bruno'),
    ).toBeVisible()
    await expect(canvas.queryByRole('checkbox', { name: 'Netflix' })).toBeNull()
  },
}

/** No Casa: the picker is hidden until the chip is on. */
export const PickerClosed: Story = {
  args: { choice: TO_PICK },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('checkbox', { name: 'Netflix' })).toBeNull()
    await userEvent.click(
      canvas.getByRole('checkbox', { name: 'Só o que temos' }),
    )
    await expect(
      canvas.getByRole('checkbox', { name: 'Netflix' }),
    ).toBeVisible()
  },
}

/** No Casa, on, with the services this Session asked. */
export const PickerOpen: Story = {
  args: { choice: TO_PICK, asked: { services: [8, 307] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('checkbox', { name: 'Globoplay' }),
    ).toBeChecked()
    await expect(canvas.getByText('dados: JustWatch')).toBeVisible()
  },
}

/** TMDB's list did not open, and nothing was asked. */
export const NoList: Story = {
  args: { choice: { household: null, offered: null }, asked: {} },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/Não deu para abrir a lista de serviços/),
    ).toBeVisible()
  },
}
