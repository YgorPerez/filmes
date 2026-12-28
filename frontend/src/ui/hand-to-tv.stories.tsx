import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { HandDialog } from './hand-to-tv'
import { dark } from './ds/theme-decorators'

// Ver na TV (#3768): what stands over the stopped film while a TV decides.

const meta = {
  title: 'Finder/Ver na TV',
  component: HandDialog,
  decorators: [dark],
  parameters: { axe: true },
  args: {
    shown: { step: 'wait', words: 'Esperando TV da sala…' },
    answer: fn(),
    cancel: fn(),
  },
} satisfies Meta<typeof HandDialog>
export default meta
type Story = StoryObj<typeof meta>

const dialog = async (name: string) =>
  within(await within(document.body).findByRole('dialog', { name }))

export const Waiting: Story = {
  play: async ({ args }) => {
    const wait = await dialog('Esperando TV da sala…')
    await userEvent.click(wait.getByRole('button', { name: 'Cancelar' }))
    await expect(args.cancel).toHaveBeenCalledOnce()
  },
}

export const WhichTv: Story = {
  args: {
    shown: {
      step: 'ask',
      title: 'Ver em qual TV?',
      answers: [
        { id: 0, text: 'TV da sala' },
        { id: 1, text: 'TV do quarto' },
      ],
    },
  },
  play: async ({ args }) => {
    const which = await dialog('Ver em qual TV?')
    await userEvent.click(which.getByRole('button', { name: 'TV do quarto' }))
    await expect(args.answer).toHaveBeenLastCalledWith(1)
  },
}

/** On a title's page (#4023), where nothing plays under it. */
export const Refused: Story = {
  args: {
    shown: {
      step: 'refused',
      words: 'Na TV, escolha quem vai assistir e tente de novo.',
    },
  },
  play: async ({ args }) => {
    const refused = await dialog(
      'Na TV, escolha quem vai assistir e tente de novo.',
    )
    await userEvent.click(refused.getByRole('button', { name: 'Fechar' }))
    await expect(args.cancel).toHaveBeenCalledOnce()
  },
}

export const Replaces: Story = {
  args: {
    shown: {
      step: 'ask',
      title: 'Substituir o que está passando na TV?',
      text: 'Maré Baixa entra no lugar.',
      answers: [{ id: 0, text: 'Substituir na TV' }],
    },
  },
  play: async ({ args }) => {
    const replace = await dialog('Substituir o que está passando na TV?')
    await expect(replace.getByText('Maré Baixa entra no lugar.')).toBeVisible()
    await userEvent.click(
      replace.getByRole('button', { name: 'Substituir na TV' }),
    )
    await expect(args.answer).toHaveBeenLastCalledWith(0)
  },
}
