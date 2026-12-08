// Idade (#1116): a child's birth year on her page, before and after it is
// set.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ChildAgeSlip } from './person-child-age'
import { Notice } from './person-parts'

const meta = {
  component: ChildAgeSlip,
  parameters: { layout: 'padded' },
  args: { slug: 'luna', name: 'Luna' },
} satisfies Meta<typeof ChildAgeSlip>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('spinbutton', { name: /Ano em que nasceu/ }),
    ).toHaveValue(null)
  },
}

export const Set: Story = {
  args: {
    birthYear: 2019,
    age: 6,
    status: <Notice>Gravado.</Notice>,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Para o filmes, Luna tem 6 anos.'),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Tirar a idade' }),
    ).toBeVisible()
  },
}

export const Refused: Story = {
  args: { problem: { field: 'ano', problem: 'required' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Falta o ano em que nasceu.')).toBeVisible()
  },
}
