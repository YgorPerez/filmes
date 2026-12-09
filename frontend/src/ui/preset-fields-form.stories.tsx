// The form of what a Programa marks (#1154): a Casa's Padrões and a
// Programa on Meu gosto post the same fields.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { ERA, POPULARITY } from './dj-panel.fixture'
import { PresetFieldsForm } from './preset-fields-form'

const meta = {
  component: PresetFieldsForm,
  args: {
    id: 'programa-0',
    action: '/meu-gosto/programas/enviar',
    label: 'Editar o Programa Encontro',
    defaults: {
      moods: ['romântico'],
      noMoods: ['assustador'],
      maxDuration: 110,
      unseen: true,
    },
    choices: {
      moods: ['leve', 'romântico', 'tenso'],
      noMoods: ['leve', 'romântico', 'tenso', 'assustador'],
      sliders: [POPULARITY, ERA],
    },
    submit: { idle: 'Salvar Programa', busy: 'Salvando…' },
  },
} satisfies Meta<typeof PresetFieldsForm>

export default meta

type Story = StoryObj<typeof meta>

export const Filled: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    const climas = within(canvas.getByRole('group', { name: 'Clima' }))
    const tense = climas.getByRole('button', { name: /^tenso/ })
    await expect(
      climas.getByRole('button', { name: /^assustador/ }),
    ).toHaveAttribute('data-state', 'exclude')
    await userEvent.click(tense)
    await expect(tense).toHaveAttribute('data-state', 'include')
    await expect(
      canvas.getByRole('spinbutton', { name: /Tempo|Duração/ }),
    ).toHaveValue(110)
    await expect(
      canvas.getByRole('button', { name: 'Salvar Programa' }),
    ).toBeEnabled()
  },
}

export const Empty: Story = { args: { defaults: {} } }
