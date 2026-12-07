// The Galeria's filters (#989, map #985): the band of what is on over the
// grid, the sheet a tap away; before the script, a GET form.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryFilterBar } from './gallery-filter-bar'
import { light } from './ds/theme-decorators'
import { GALLERY_OPTIONS } from './gallery.fixture'

const meta = {
  component: GalleryFilterBar,
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
  args: {
    options: GALLERY_OPTIONS,
    search: { genero: 'Drama', 'sem-genero': 'Horror', 'sem-clima': 'tenso' },
    onSearch: fn(),
  },
} satisfies Meta<typeof GalleryFilterBar>

export default meta

type Story = StoryObj<typeof meta>

/** Three on: each on the band, the excluded ones apart. */
export const Band: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('button', { name: /^Filtros/ })).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Tirar sem tenso' }))
    await expect(args.onSearch).toHaveBeenCalledWith({
      genero: 'Drama',
      'sem-genero': 'Horror',
    })
    await expect(
      await within(document.body).findByRole('button', { name: 'Desfazer' }),
    ).toBeInTheDocument()
  },
}

/** The sheet open over the Galeria, the order and minimums in it too. */
export const Sheet: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: /^Filtros/ }),
    )
    const sheet = within(
      within(document.body).getByRole('dialog', { name: 'Filtros' }),
    )
    await expect(sheet.getByLabelText('Ordem')).toBeVisible()
    await expect(sheet.getByRole('button', { name: /^Drama/ })).toBeVisible()
  },
}

/** No script yet: the disclosure with the GET form. */
export const WithoutScript: Story = {
  args: { onSearch: undefined },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByText('Filtros · 3'))
    await expect(
      page.getByRole('checkbox', { name: 'Excluir Terror' }),
    ).toBeChecked()
  },
}
