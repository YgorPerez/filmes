import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { NotaScale } from './nota-scale'
import { dark, light } from './theme-decorators'

// The 1 to 10 scale (#990): a tap gives the Nota, the chosen cell in the
// velvet and in bold.

function Rate({ start = null }: { start?: number | null }) {
  const [value, setValue] = useState<number | null>(start)
  return (
    <NotaScale
      label="Sua nota"
      value={value}
      onRate={setValue}
      hint="Um toque no número grava a nota."
    />
  )
}

const meta = {
  title: 'Design system/Nota scale',
  parameters: { axe: true, tapTargets: true },
  component: Rate,
  decorators: [light],
} satisfies Meta<typeof Rate>

export default meta

type Story = StoryObj<typeof meta>

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const group = within(canvasElement).getByRole('group', {
      name: 'Sua nota',
    })
    await userEvent.click(within(group).getByRole('button', { name: 'Nota 8' }))
    await expect(
      within(group).getByRole('button', { name: 'Nota 8' }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

export const Rated: Story = { args: { start: 7 } }

export const RatedDark: Story = { args: { start: 7 }, decorators: [dark] }
