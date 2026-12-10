// Idade (#1116): a child's birth year on her page, before and after it is
// set.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ChildAgeSlip } from './person-child-age'
import { PERSON_CHILD_AGE } from './person-child-age.copy'
import { PlainNotice } from './person-parts'

const meta = {
  component: ChildAgeSlip,
  parameters: { layout: 'padded' },
  args: { slug: 'luna', name: 'Luna' },
} satisfies Meta<typeof ChildAgeSlip>

export default meta

type Story = StoryObj<typeof meta>

/** What the form of the button with this name posts. */
const fieldsOf = (canvasElement: HTMLElement, button: string) =>
  Object.fromEntries(
    new FormData(
      within(canvasElement)
        .getByRole('button', { name: button })
        .closest('form')!,
    ),
  )

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('spinbutton', { name: /Ano em que nasceu/ }),
    ).toHaveValue(null)
    await expect(fieldsOf(canvasElement, PERSON_CHILD_AGE.save)).toEqual({
      acao: 'nascimento',
      ano: '',
    })
    await expect(
      canvas.queryByRole('button', { name: 'Tirar a idade' }),
    ).toBeNull()
  },
}

export const Set: Story = {
  args: {
    birthYear: 2019,
    age: 6,
    status: <PlainNotice>Gravado.</PlainNotice>,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Para o filmes, Luna tem 6 anos.'),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: 'Tirar a idade' }),
    ).toBeVisible()
    await expect(fieldsOf(canvasElement, PERSON_CHILD_AGE.save)).toMatchObject({
      ano: '2019',
    })
    await expect(fieldsOf(canvasElement, 'Tirar a idade')).toMatchObject({
      acao: 'nascimento',
      tirar: 'sim',
    })
  },
}

/** Born long ago: she is grown for the filmes. */
export const Grown: Story = {
  args: { birthYear: 2000, age: null },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(PERSON_CHILD_AGE.grown('Luna')),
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
