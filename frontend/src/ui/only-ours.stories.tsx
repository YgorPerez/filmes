// Só o que temos on the forms (#500): "Tanto faz | Só o que temos"
// (#1581), and under Só o que temos the Casa's services named, or, with
// no Casa, the picker.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { FROM_HOUSEHOLD, TO_PICK } from './only-ours.fixture'
import { OnlyOurs } from './only-ours'
import { ONLY_OURS } from './only-ours.copy'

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

/** A Casa with services: Tanto faz to start; Só o que temos names them. */
export const FromHousehold: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('radio', { name: 'Tanto faz' })).toBeChecked()
    await expect(
      canvas.getByText('Netflix e Max, da Casa do Bruno'),
    ).not.toBeVisible()
    await userEvent.click(canvas.getByText('Só o que temos'))
    await expect(
      canvas.getByText('Netflix e Max, da Casa do Bruno'),
    ).toBeVisible()
    await expect(canvas.queryByRole('checkbox', { name: 'Netflix' })).toBeNull()
  },
}

/** No Casa: the picker is hidden until Só o que temos. */
export const PickerClosed: Story = {
  args: { choice: TO_PICK },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.queryByRole('checkbox', { name: 'Netflix' })).toBeNull()
    await userEvent.click(canvas.getByText('Só o que temos'))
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

/** TMDB's list did not open, but the step lists services of its own
 * below (#1645): the picker says nothing. */
export const NoListButListed: Story = {
  args: {
    choice: { household: null, offered: null },
    asked: {},
    listed: true,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText(ONLY_OURS.lead)).toBeVisible()
    await expect(canvas.queryByText(ONLY_OURS.noList)).toBeNull()
  },
}
