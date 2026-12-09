// The filter sheet's year shortcuts and offer types (#1177): over the
// sheet's draft, and as a plain form's fields.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { light } from './ds/theme-decorators'
import { GalleryOfferFilters } from './gallery-offer-filters'

const meta = {
  component: GalleryOfferFilters,
  parameters: { axe: true, tapTargets: true },
  decorators: [
    (Story) => (
      <div className="flex max-w-[390px] flex-col gap-4 p-4">
        <Story />
      </div>
    ),
    light,
  ],
  args: { search: { servico: 8 }, set: fn() },
} satisfies Meta<typeof GalleryOfferFilters>

export default meta

type Story = StoryObj<typeof meta>

/** A service on: assinatura and grátis count, and aluguel can join. */
export const WithAService: Story = {
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('button', { name: /^Aluguel/ }))
    await expect(args.set).toHaveBeenCalledWith({
      servico: 8,
      oferta: 'assinatura,gratis,aluguel',
    })
  },
}

/** No service on: only the year shortcuts, "Ano passado" chosen. */
export const OnlyTheYears: Story = {
  args: { search: { ano: 'passado' } },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('radio', { name: 'Ano passado' })).toBeChecked()
    await expect(page.queryByRole('group')).toBeNull()
  },
}

/** Before the script: the fields of the GET form. */
export const PlainForm: Story = {
  args: { search: { servico: 8, oferta: 'aluguel,compra' }, set: undefined },
}
