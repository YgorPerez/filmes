// A button's words while its post is on the way (#1237, #1285): the words
// stay on screen, a pulsing line under them, the button busy and dimmed,
// the waiting words for the reader alone.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { buttonVariants } from './button-variants'
import { BusyLabel } from './busy-label'

const meta = {
  component: BusyLabel,
  args: {
    busy: false,
    label: 'Gravar e fechar a Sessão',
    pending: 'Salvando…',
  },
  render: (args) => (
    <button
      type="button"
      disabled={args.busy}
      className={buttonVariants({ variant: 'option' })}
    >
      <BusyLabel {...args} />
    </button>
  ),
} satisfies Meta<typeof BusyLabel>

export default meta

type Story = StoryObj<typeof meta>

/** The button's words. */
export const Idle: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Gravar e fechar a Sessão',
      }),
    ).toBeTruthy()
  },
}

/** On the way: the words still there, the line under them, busy. */
export const Busy: Story = {
  args: { busy: true },
  play: async ({ canvasElement }) => {
    const button = within(canvasElement).getByRole('button', {
      name: 'Salvando…',
    })
    await expect(button).toBeDisabled()
    await expect(button).toHaveAttribute('aria-busy', 'true')
    await expect(
      within(button).getByText('Gravar e fechar a Sessão'),
    ).toBeVisible()
  },
}
