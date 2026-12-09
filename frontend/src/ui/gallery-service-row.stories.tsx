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
    await userEvent.click(within(row).getByRole('link', { name: 'Max' }))
    await expect(args.go).toHaveBeenCalledWith({ servico: 1899 })
  },
}

/** Netflix and Globoplay on: the ring, the check and the name say so. */
export const TwoOn: Story = {
  args: { search: { servico: '8,307' } },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement)
    await expect(
      row.getByRole('link', { name: 'Netflix, filtro ligado' }),
    ).toHaveAttribute('aria-current', 'true')
    await expect(row.getByRole('link', { name: 'Max' })).not.toHaveAttribute(
      'aria-current',
    )
  },
}
