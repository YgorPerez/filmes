// A Dono's Programas (#635, #1154): Meu gosto's list, the app's and hers,
// empty and filled, and the "Salvar como Programa" fold of the session forms.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ERA, POPULARITY } from './dj-panel.fixture'
import { ProgramList, SaveProgram } from './programs'
import { PROGRAM_ANSWERS, PROGRAMS } from './programs.copy'

const CHOICES = {
  moods: ['leve', 'pra rir', 'romântico', 'assustador'],
  noMoods: ['leve', 'pra rir', 'romântico', 'assustador'],
  sliders: [POPULARITY, ERA],
}

const OWN = [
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
]

const meta = {
  component: ProgramList,
  args: {
    programs: {
      programs: [
        {
          name: 'Noite com as crianças',
          fields: { moods: ['leve', 'pra rir'], child: 0, maxDuration: 110 },
          own: false,
        },
        {
          name: 'Encontro',
          fields: { moods: ['romântico'], noMoods: ['assustador'] },
          own: false,
        },
        ...OWN,
      ],
      changed: false,
      choices: CHOICES,
    },
  },
} satisfies Meta<typeof ProgramList>

export default meta

type Story = StoryObj<typeof meta>

const answered =
  (role: 'alert' | 'status', text: string) =>
  async (canvasElement: HTMLElement) => {
    await expect(within(canvasElement).getByRole(role).textContent).toBe(text)
  }
const saved = answered('status', PROGRAM_ANSWERS.salvo)
const nameTaken = answered('alert', PROGRAM_ANSWERS['programa-usado'])

export const Filled: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', {
        name: 'Excluir o Programa Sexta com a Iara',
      }),
    ).toBeEnabled()
    // The app's Programas have no Excluir (#1364).
    await expect(
      canvas.queryByRole('button', { name: 'Excluir o Programa Encontro' }),
    ).toBeNull()
    await expect(canvas.getByText('leve · até 2h · nada triste')).toBeVisible()
  },
}

/** Editing one of the app's: the same form as one of hers. */
export const EditingFixed: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getAllByText(PROGRAMS.list.edit)[1]!)
    const form = within(
      canvas.getByRole('form', { name: 'Editar o Programa Encontro' }),
    )
    await expect(form.getByRole('textbox', { name: /Nome/ })).toHaveValue(
      'Encontro',
    )
    await expect(
      form.getByRole('button', { name: /^romântico/ }),
    ).toHaveAttribute('data-state', 'include')
  },
}

/** She changed one of the app's and hid the other: "Restaurar padrões". */
export const Changed: Story = {
  args: {
    programs: {
      programs: [
        {
          name: 'Encontro',
          fields: { moods: ['romântico'], maxDuration: 100 },
          own: true,
          overrides: true as const,
        },
        ...OWN,
      ],
      changed: true,
      choices: CHOICES,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('do app, mudado por você · romântico · até 1h40'),
    ).toBeVisible()
    await expect(
      canvas.getByRole('button', { name: PROGRAMS.list.restore }),
    ).toBeEnabled()
  },
}

export const Empty: Story = {
  args: { programs: { programs: [], changed: false, choices: CHOICES } },
}

export const Saved: Story = {
  args: { answer: 'salvo' },
  play: async ({ canvasElement }) => {
    await saved(canvasElement)
  },
}

export const NameTaken: Story = {
  args: { answer: 'programa-usado' },
  play: async ({ canvasElement }) => {
    await nameTaken(canvasElement)
  },
}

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
