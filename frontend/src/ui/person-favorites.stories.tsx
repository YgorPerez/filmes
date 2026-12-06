// The Favoritos on the Pessoa page (#660): none yet, the 4 she picked, and
// the editor open.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { FavoritesSlip } from './person-favorites'

const FOUR = [
  { film: 'tt9000103', title: 'Cidade de Vidro', year: 2018 },
  { film: 'tt9000101', title: 'O Farol de Areia', year: 2012 },
  { film: 'tt9000102', title: 'Maré Baixa', year: 2015 },
  { film: 'tt9000104', title: 'As Horas Lentas', year: 2021 },
]

const meta = {
  component: FavoritesSlip,
  parameters: { layout: 'padded' },
  args: { slug: 'iara', favorites: [], own: false },
} satisfies Meta<typeof FavoritesSlip>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Nenhum Favorito ainda.')).toBeVisible()
  },
}

export const FourFilms: Story = {
  args: { favorites: FOUR },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // The title shows on the slip and again in the editor's list.
    const [shown] = canvas.getAllByText('Cidade de Vidro (2018)')
    await expect(shown).toBeVisible()
  },
}

export const Editing: Story = {
  args: { favorites: FOUR.slice(0, 2), open: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Subir O Farol de Areia' }),
    ).toBeVisible()
  },
}
