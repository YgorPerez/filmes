// "Tenho um código" on /participar (#646): the Session's six characters,
// typed instead of the link.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { JoinCodeForm } from './join-code'
import { JOIN_CODE } from './join-code.copy'

const meta = {
  title: 'Sessões/Tenho um código',
  component: JoinCodeForm,
  args: {},
} satisfies Meta<typeof JoinCodeForm>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Inside /participar it is a section of the page.
    await expect(
      canvas.getByRole('heading', { level: 2, name: JOIN_CODE.title }),
    ).toBeVisible()
    const field = canvas.getByRole('textbox', { name: /Código da Sessão/u })
    await expect(field).not.toHaveAttribute('aria-invalid')
    await expect(field).not.toHaveAttribute('aria-describedby')
    await userEvent.type(field, 'k7p3xm')
    await expect(field).toHaveValue('k7p3xm')
    await expect(
      canvas.getByRole('button', { name: JOIN_CODE.enter }),
    ).toBeVisible()
  },
}

/** A told Session's code: the field says so. */
export const Told: Story = {
  args: { refusal: 'contada' },
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole('textbox', {
      name: /Código da Sessão/u,
    })
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(JOIN_CODE.refusals.contada)
  },
}

/** The bare /participar: the form is the page, its title the page's. */
export const Unknown: Story = {
  args: { refusal: 'inexistente', page: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('heading', {
        level: 1,
        name: JOIN_CODE.title,
      }),
    ).toBeVisible()
    const field = within(canvasElement).getByRole('textbox', {
      name: /Código da Sessão/u,
    })
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(
      JOIN_CODE.refusals.inexistente,
    )
  },
}

export const Waiting: Story = { args: { refusal: 'espera' } }
