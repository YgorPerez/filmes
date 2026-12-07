import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { Choices, Select, TextArea, TextField } from './field'
import { dark, light } from './theme-frame'

const meta = {
  title: 'Design system/Field',
  parameters: { axe: true, tapTargets: true },
  component: TextField,
  args: { label: 'Nome da Lista', hint: 'Até 100 letras.' },
  decorators: [light],
} satisfies Meta<typeof TextField>

export default meta

type Story = StoryObj<typeof meta>

export const Text: Story = {
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole('textbox', {
      name: 'Nome da Lista',
    })
    await userEvent.type(field, 'Para ver com a Iara')
    await expect(field).toHaveValue('Para ver com a Iara')
    await expect(field).toHaveAccessibleDescription('Até 100 letras.')
  },
}

/** The error says what is wrong and how to fix it, with the mark. */
export const Error: Story = {
  args: { error: 'Escreva um nome para a Lista.', hint: undefined },
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole('textbox')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(
      'Escreva um nome para a Lista.',
    )
  },
}

export const Search: Story = {
  args: {
    label: 'Buscar',
    icon: 'search',
    type: 'search',
    placeholder: 'Filme, pessoa ou tag',
    hint: undefined,
  },
  decorators: [dark],
}

/** The browser's own select, dressed. */
export const SelectField: Story = {
  render: () => (
    <Select
      label="Ordenar por"
      defaultValue="votes"
      options={[
        { value: 'votes', label: 'Mais votados' },
        { value: 'rating', label: 'Maior nota' },
        { value: 'year', label: 'Mais novos' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const select = within(canvasElement).getByRole('combobox', {
      name: 'Ordenar por',
    })
    await userEvent.selectOptions(select, 'rating')
    await expect(select).toHaveValue('rating')
  },
}

export const SelectDark: Story = {
  decorators: [dark],
  render: () => (
    <Select
      label="Década"
      error="Escolha uma década."
      options={[{ value: '', label: 'Qualquer' }]}
    />
  ),
}

/** Several lines: a comment, with its limit under it. */
export const Area: Story = {
  render: () => (
    <TextArea
      label="Seu comentário"
      hint="Até 2.000 letras."
      name="texto"
      maxLength={2000}
    />
  ),
  play: async ({ canvasElement }) => {
    const field = within(canvasElement).getByRole('textbox', {
      name: 'Seu comentário',
    })
    await userEvent.type(field, 'Que filme.')
    await expect(field).toHaveValue('Que filme.')
  },
}

/** One of a few, each a 44px row. */
export const OneOfAFew: Story = {
  render: () => (
    <Choices
      legend="Motivo"
      name="motivo"
      options={[
        { value: 'spam', label: 'Spam' },
        { value: 'harassment', label: 'Assédio' },
        { value: 'other', label: 'Outro' },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('radio', { name: 'Assédio' }))
    await expect(page.getByRole('radio', { name: 'Assédio' })).toBeChecked()
  },
}
