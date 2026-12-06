// The Galeria's filters alone (#556), as the column from 900px shows them;
// on the phone it is the sheet, closed until the Galeria's button opens it
// (`gallery.stories.tsx`, FiltersOpen).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { GalleryFilters } from './gallery-filters'
import { GALLERY_OPTIONS } from './gallery.fixture'

const meta = {
  component: GalleryFilters,
  args: { options: GALLERY_OPTIONS, search: {} },
} satisfies Meta<typeof GalleryFilters>

export default meta

type Story = StoryObj<typeof meta>

export const Plain: Story = {}

/** What a link says, on the controls: "Tirar os filtros" with some on. */
export const FromALink: Story = {
  args: {
    search: { genero: 'Comedy', decada: 1990, nota: 6.5, lista: 'sim' },
  },
  play: async ({ canvasElement }) => {
    if (window.innerWidth < 900) return
    const form = within(canvasElement).getByRole('search', { name: 'Filtros' })
    await expect(
      within(form).getByLabelText('Nota mínima no IMDb'),
    ).toHaveValue('6.5')
    await expect(
      within(form).getByRole('link', { name: 'Tirar os filtros' }),
    ).toBeVisible()
  },
}

/** The Climas as chips (#557), two of them checked by the link. */
export const Climas: Story = {
  args: { search: { clima: 'assustador,pra rir' } },
  play: async ({ canvasElement }) => {
    if (window.innerWidth < 900) return
    const form = within(canvasElement).getByRole('search', { name: 'Filtros' })
    await expect(
      within(form).getByRole('checkbox', { name: 'assustador' }),
    ).toBeChecked()
    await expect(
      within(form).getByRole('checkbox', { name: 'leve' }),
    ).not.toBeChecked()
  },
}

/** The streaming services as chips (#559), two of them checked by the
 * link. */
export const Services: Story = {
  args: { search: { servico: '8,307' } },
  play: async ({ canvasElement }) => {
    if (window.innerWidth < 900) return
    const form = within(canvasElement).getByRole('search', { name: 'Filtros' })
    await expect(
      within(form).getByRole('checkbox', { name: 'Globoplay' }),
    ).toBeChecked()
    await expect(
      within(form).getByRole('checkbox', { name: 'Max' }),
    ).not.toBeChecked()
  },
}
