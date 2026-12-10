// "Já vi?" and "Classificação" (#1294): the one block of the Galeria's
// Filtros and of Ajustar.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { Select } from './ds/field'
import { dark, light } from './ds/theme-decorators'
import { RatingElsewhere, SeenAndRating } from './seen-and-rating'

const OPTIONS = [
  { value: '', label: 'Tanto faz' },
  { value: 'sim', label: 'Já vi' },
  { value: 'nao', label: 'Não vi' },
] as const

function Galeria() {
  const [seen, setSeen] = useState<'' | 'sim' | 'nao'>('')
  return (
    <SeenAndRating
      seen={{
        label: 'Já vi?',
        options: OPTIONS,
        value: seen,
        onChange: setSeen,
      }}
      rating={
        <Select
          label="Classificação até"
          options={[
            { value: '', label: 'Qualquer' },
            { value: '12', label: 'Até 12' },
          ]}
          defaultValue=""
        />
      }
    />
  )
}

const meta = {
  parameters: { axe: true, tapTargets: true },
  component: Galeria,
  decorators: [light],
} satisfies Meta<typeof Galeria>

export default meta

type Story = StoryObj<typeof meta>

/** The Galeria's: her "Já vi?" and "Classificação até". */
export const Gallery: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(page.getByRole('radio', { name: 'Não vi' }))
    await expect(page.getByRole('radio', { name: 'Não vi' })).toBeChecked()
    await expect(page.getByLabelText('Classificação até')).toBeVisible()
  },
}

export const GalleryDark: Story = { decorators: [dark] }

/** Where the rating is another control's: the line that says where. */
export const RatingByChild: Story = {
  render: () => (
    <SeenAndRating
      rating={
        <RatingElsewhere>
          Segue a idade da criança mais nova, em Quem vai assistir.
        </RatingElsewhere>
      }
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/criança mais nova/),
    ).toBeVisible()
  },
}
