// Explorar's quick filters (#1478): Gênero, Década, Nota mínima, Onde
// assistir and Já vi, each a chip whose menu is a list of links.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryQuickFilters } from './gallery-quick-filters'
import { GALLERY_PAGE } from './gallery.fixture'

const meta = {
  component: GalleryQuickFilters,
  parameters: { axe: true, tapTargets: true },
  args: { options: GALLERY_PAGE.options, search: {}, go: fn() },
  decorators: [
    (Story) => (
      <div className="relative flex min-h-[28rem] flex-wrap items-start gap-2 bg-canvas p-4">
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof GalleryQuickFilters>

export default meta

type Story = StoryObj<typeof meta>

/** Nothing on: each chip says its name; a tap opens its menu, and a
 * choice goes there in place. */
export const Off: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByText('Nota mínima'))
    const menu = page.getByRole('list', { name: 'Nota mínima' })
    await userEvent.click(within(menu).getByRole('link', { name: '8 ou mais' }))
    await expect(args.go).toHaveBeenCalledWith({ nota: 8 })
  },
}

/** Filters on: each chip says what, on the velvet's tint. */
export const On: Story = {
  args: {
    search: { genero: 'Drama,Comedy', nota: 7.5, visto: 'nao', servico: 8 },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Gênero · 2')).toBeVisible()
    await expect(page.getByText('Nota 7,5+')).toBeVisible()
    // The chip's words, not the menu's choice of the same name.
    await expect(
      page.getByText('Não vi', { selector: 'summary span' }),
    ).toBeVisible()
    await expect(page.getByText('Onde assistir: Netflix')).toBeVisible()
  },
}
