// Explorar's quick filters (#1478): Gênero, Década, Nota mínima and Onde
// assistir, each a chip whose menu is a list of links, and Já vi, the
// toggle triplo (#1543).
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { GalleryQuickFilters, GallerySortMenu } from './gallery-quick-filters'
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
    // Já vi is the toggle triplo, right in the row (#1543).
    await expect(
      within(page.getByRole('group', { name: 'Já vi' })).getByRole('link', {
        name: 'Não vi',
      }),
    ).toHaveAttribute('aria-current', 'true')
    await expect(page.getByText('Onde assistir: Netflix')).toBeVisible()
  },
}

/** Gênero and Década open on "Tanto faz", as Já vi does (#1556): it is
 * the group off, never counted on the chip, and a tap takes the group's
 * values out. */
export const GroupAny: Story = {
  args: { search: { genero: 'Drama', decada: '1990' } },
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Gênero: Drama')).toBeVisible()
    await userEvent.click(page.getByText('Década: anos 90'))
    const menu = page.getByRole('list', { name: 'Década' })
    const any = within(menu).getAllByRole('link')[0]
    await expect(any).toHaveAccessibleName('Tanto faz')
    await userEvent.click(any as HTMLElement)
    await expect(args.go).toHaveBeenCalledWith({ genero: 'Drama' })
  },
}

/** The Ordenar button (#1543): a chip of the row, its menu the orders,
 * Nota prevista and the new ones among them. */
export const Sort: Story = {
  render: (args) => <GallerySortMenu search={args.search} go={args.go} />,
  args: { search: { ordem: 'curtos' } },
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByText('Ordenar: Mais curtos'))
    const menu = page.getByRole('list', { name: 'Ordem' })
    await userEvent.click(
      within(menu).getByRole('link', { name: 'Nota prevista' }),
    )
    await expect(args.go).toHaveBeenCalledWith({ ordem: 'prevista' })
  },
}
