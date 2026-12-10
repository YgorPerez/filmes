// Explorar's search box (#1478): the title search over the grid, which
// keeps the filters on.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryTitleSearch } from './gallery-title-search'

const meta = {
  component: GalleryTitleSearch,
  parameters: { axe: true, tapTargets: true },
  args: { search: { genero: 'Drama' }, go: fn() },
} satisfies Meta<typeof GalleryTitleSearch>

export default meta

type Story = StoryObj<typeof meta>

/** Enter searches at once, on top of the filter on; Limpar takes it out. */
export const Typing: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    const box = page.getByRole('searchbox', { name: 'Buscar no Catálogo' })
    await userEvent.type(box, 'farol{Enter}')
    await expect(args.go).toHaveBeenLastCalledWith({
      genero: 'Drama',
      q: 'farol',
    })
    await userEvent.click(page.getByRole('button', { name: 'Limpar a busca' }))
    await expect(args.go).toHaveBeenLastCalledWith({ genero: 'Drama' })
  },
}

/** Before the JavaScript: a GET form to Explorar with the filters on. */
export const Plain: Story = {
  args: { search: { q: 'farol', genero: 'Drama' }, go: undefined },
  play: async ({ canvasElement }) => {
    const form = canvasElement.querySelector('form')
    await expect(form?.getAttribute('action')).toBe('/explorar')
    await expect(
      form?.querySelector<HTMLInputElement>('input[name="genero"]')?.value,
    ).toBe('Drama')
  },
}
