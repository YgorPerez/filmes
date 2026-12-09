// The Galeria's row of service logos (#1177): the Casa's Serviços above
// the grid, each a toggle of its filter.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { light } from './ds/theme-decorators'
import { GalleryServiceRow } from './gallery-service-row'
import { GALLERY_OPTIONS } from './gallery.fixture'

const meta = {
  component: GalleryServiceRow,
  parameters: { axe: true, tapTargets: true },
  decorators: [light],
  args: { services: GALLERY_OPTIONS.serviceRow, search: {}, go: fn() },
} satisfies Meta<typeof GalleryServiceRow>

export default meta

type Story = StoryObj<typeof meta>

/** None on: a tap on Max turns its filter on. */
export const Plain: Story = {
  play: async ({ canvasElement, args }) => {
    const row = within(canvasElement).getByRole('navigation', {
      name: 'Onde assistir',
    })
    await expect(
      within(row)
        .getAllByRole('link')
        .map((a) => a.getAttribute('aria-label')),
    ).toEqual(['Netflix', 'Prime Video', 'Disney+', 'Max', 'Globoplay'])
    await expect(within(row).getByText('dados: JustWatch')).toBeVisible()
    await userEvent.click(within(row).getByRole('link', { name: 'Max' }))
    await expect(args.go).toHaveBeenCalledWith({ servico: 1899 })
  },
}

/** Netflix and Globoplay on: the ring, the check and the name say so. */
export const TwoOn: Story = {
  args: { search: { servico: '8,307', oferta: 'aluguel' } },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement)
    const netflix = row.getByRole('link', { name: 'Netflix, filtro ligado' })
    await expect(netflix).toHaveAttribute('aria-current', 'true')
    // Its link takes the filter out, keeping the others.
    await expect(netflix).toHaveAttribute(
      'href',
      '/galeria?servico=307&oferta=aluguel',
    )
    const max = row.getByRole('link', { name: 'Max' })
    await expect(max).not.toHaveAttribute('aria-current')
    await expect(max).toHaveAttribute(
      'href',
      '/galeria?servico=8%2C307%2C1899&oferta=aluguel',
    )
  },
}

/** Without the script each logo is a link that keeps the other filters. */
export const Links: Story = {
  args: { search: { genero: 'Drama' }, go: undefined },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Netflix' }),
    ).toHaveAttribute('href', '/galeria?genero=Drama&servico=8')
  },
}

/** A tap on an excluded service includes it. */
export const Excluded: Story = {
  args: { search: { 'sem-servico': 8 }, go: undefined },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'Netflix' }),
    ).toHaveAttribute('href', '/galeria?servico=8')
  },
}

/** No service to offer, no row. */
export const NoService: Story = {
  args: { services: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.textContent).toBe('')
  },
}
