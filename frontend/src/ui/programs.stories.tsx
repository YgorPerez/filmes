// A Dono's own Programas (#635): Meu gosto's list, empty and filled, and
// the "Salvar como Programa" fold of the session forms.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ProgramList, SaveProgram } from './programs'

const meta = {
  component: ProgramList,
  args: {
    programs: [
      {
        name: 'Sexta com a Iara',
        fields: { moods: ['leve'], maxDuration: 120, noSad: true },
        own: true,
      },
      {
        name: 'Domingo de terror',
        fields: { moods: ['assustador'], unseen: true },
        own: true,
      },
    ],
  },
} satisfies Meta<typeof ProgramList>

export default meta

type Story = StoryObj<typeof meta>

export const Filled: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', {
        name: 'Excluir o Programa Sexta com a Iara',
      }),
    ).toBeEnabled()
    await expect(canvas.getByText('leve · até 2h · nada triste')).toBeVisible()
  },
}

export const Empty: Story = { args: { programs: [] } }

export const Renamed: Story = { args: { answer: 'renomeado' } }

export const NameTaken: Story = { args: { answer: 'programa-usado' } }

/** The fold under a session form, inside the form it posts. */
export const SaveDialog: StoryObj<typeof SaveProgram> = {
  render: (args) => (
    <form method="post" action="/sessoes/nova/enviar">
      <SaveProgram {...args} />
    </form>
  ),
  args: { refusal: 'programa-vazio' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('textbox', { name: /Nome do Programa/ }),
    ).toHaveAttribute('aria-invalid', 'true')
  },
}

export const SaveDialogSaved: StoryObj<typeof SaveProgram> = {
  ...SaveDialog,
  args: { saved: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/Programa salvo/),
    ).toBeVisible()
  },
}
