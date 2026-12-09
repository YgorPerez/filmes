import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { Segmented } from './segmented'
import { dark, light } from './theme-decorators'

function Kind({ showLabel = false }: { showLabel?: boolean }) {
  const [kind, setKind] = useState<'film' | 'show'>('film')
  return (
    <Segmented
      label="Tipo"
      showLabel={showLabel}
      value={kind}
      onChange={setKind}
      options={[
        { value: 'film', label: 'Filmes' },
        { value: 'show', label: 'Séries' },
      ]}
    />
  )
}

const meta = {
  title: 'Design system/Segmented',
  parameters: { axe: true, tapTargets: true },
  component: Kind,
  decorators: [light],
} satisfies Meta<typeof Kind>

export default meta

type Story = StoryObj<typeof meta>

export const FilmsOrShows: Story = {
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole('radiogroup', {
      name: 'Tipo',
    })
    await userEvent.click(within(group).getByRole('radio', { name: 'Séries' }))
    await expect(
      within(group).getByRole('radio', { name: 'Séries' }),
    ).toBeChecked()
    await userEvent.keyboard('{ArrowLeft}')
    await expect(
      within(group).getByRole('radio', { name: 'Filmes' }),
    ).toBeChecked()
  },
}

export const Dark: Story = { decorators: [dark] }

/** The name above the track (#1235), where the options alone mislead. */
export const WithLabel: Story = {
  args: { showLabel: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByText('Tipo')).toBeVisible()
    await expect(
      canvas.getByRole('radiogroup', { name: 'Tipo' }),
    ).toBeInTheDocument()
  },
}
