// A ranking (#611): people with links, and films with their tapes.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import farol from '../fixture-posters/tt9000101.svg?url'
import milagres from '../fixture-posters/tt9000601.svg?url'
import { BarList } from './bar-list'

const meta = {
  component: BarList,
  parameters: { axe: true },
  args: {
    caption: 'Diretores mais vistos',
    items: [
      { label: 'Helena Prado', value: 12, href: '#helena' },
      { label: 'Rui Lobo', value: 7, href: '#rui' },
      { label: 'Ana Beatriz Vasconcelos de Albuquerque', value: 3 },
      { label: 'Teo Matos', value: 1 },
    ],
  },
} satisfies Meta<typeof BarList>

export default meta

type Story = StoryObj<typeof meta>

export const People: Story = {
  play: async ({ canvasElement }) => {
    const list = within(canvasElement).getByRole('list', {
      name: 'Diretores mais vistos',
    })
    await expect(within(list).getAllByRole('listitem')).toHaveLength(4)
    await expect(
      within(list).getByRole('link', { name: 'Helena Prado' }),
    ).toBeVisible()
  },
}

/** Films, each with its tape; one without a poster shows its initial. */
export const Films: Story = {
  args: {
    caption: 'Filmes mais Trocados',
    items: [
      { label: 'O Farol de Areia', value: 5, poster: farol },
      { label: 'Milagres de Domingo', value: 4, poster: milagres },
      { label: 'Quermesse', value: 2, poster: null },
    ],
  },
}

/** Hers beside another's (#622): the bars in her colour. */
export const InHerColour: Story = { args: { color: 2 } }
