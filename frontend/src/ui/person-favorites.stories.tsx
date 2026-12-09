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
    // In her order.
    await expect(
      canvas
        .getAllByRole('listitem')
        .slice(0, 4)
        .map((li) => li.textContent),
    ).toEqual([
      'Cidade de Vidro (2018)',
      'O Farol de Areia (2012)',
      'Maré Baixa (2015)',
      'As Horas Lentas (2021)',
    ])
  },
}

export const Editing: Story = {
  args: { favorites: FOUR.slice(0, 3), open: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Subir O Farol de Areia' }),
    ).toBeVisible()
    // Every button posts the whole list as it would be after it.
    const posts = (name: string) =>
      new FormData(canvas.getByRole('button', { name }).closest('form')!).get(
        'filmes',
      )
    await expect(posts('Subir Maré Baixa')).toBe(
      'tt9000103,tt9000102,tt9000101',
    )
    await expect(posts('Descer Cidade de Vidro')).toBe(
      'tt9000101,tt9000103,tt9000102',
    )
    await expect(posts('Tirar O Farol de Areia dos Favoritos')).toBe(
      'tt9000103,tt9000102',
    )
    // The first does not go up, nor the last down.
    await expect(
      canvas.queryByRole('button', { name: 'Subir Cidade de Vidro' }),
    ).toBeNull()
    await expect(
      canvas.queryByRole('button', { name: 'Descer Maré Baixa' }),
    ).toBeNull()
    // With room, the search adds at the end.
    await expect(
      new FormData(
        canvas.getByRole<HTMLFormElement>('form', {
          name: 'Acrescentar Favorito',
        }),
      ).get('filmes'),
    ).toBe('tt9000103,tt9000101,tt9000102')
  },
}

/** Four is the most: no form to add, and it says so. */
export const EditingFull: Story = {
  args: { favorites: FOUR, open: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('form', { name: 'Acrescentar Favorito' }),
    ).toBeNull()
    await expect(canvas.getByText(/Já são 4 Favoritos/u)).toBeVisible()
  },
}
