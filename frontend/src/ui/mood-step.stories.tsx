// The Clima step of Pedir filme (#1580): one row of Climas, three states
// each (puxa, nada de, back to normal), and "Só esses climas" once a
// Clima puxa.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import type { FilterState } from './ds/filter-state'
import { dark, light } from './ds/theme-decorators'
import { MoodStep } from './mood-step'
import { REQUEST_STEPS } from './request-steps.copy'

const MOODS = ['leve', 'pra rir', 'tenso', 'assustador', 'sombrio']

/** The step in a form, with the list filters it writes. */
function Held({
  chosen,
  start,
}: {
  chosen: readonly string[]
  start: FilterState
}) {
  const [filters, setFilters] = useState(start)
  return (
    <form aria-label="Pedido" className="flex flex-col gap-lg">
      <MoodStep
        moods={MOODS}
        chosen={chosen}
        filters={filters}
        onFilters={setFilters}
      />
      <output aria-label="Filtros">{JSON.stringify(filters)}</output>
    </form>
  )
}

const meta = {
  parameters: { axe: true, tapTargets: true },
  component: Held,
  args: { chosen: [], start: {} },
  decorators: [light],
} satisfies Meta<typeof Held>

export default meta

type Story = StoryObj<typeof meta>

const chip = (canvas: ReturnType<typeof within>, mood: string) =>
  canvas.getByRole('button', { name: new RegExp(`^(nada de )?${mood}`, 'u') })

/** Nothing asked: every Clima free, and no switch until one puxa. */
export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.queryByRole('switch', { name: REQUEST_STEPS.clima.only }),
    ).toBeNull()
    await userEvent.click(chip(canvas, 'leve'))
    await expect(chip(canvas, 'leve')).toHaveAttribute('data-state', 'include')
    const only = canvas.getByRole('switch', { name: REQUEST_STEPS.clima.only })
    await expect(only).toHaveAttribute('aria-checked', 'false')
    await userEvent.click(only)
    await expect(only).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(chip(canvas, 'tenso'))
    await userEvent.click(chip(canvas, 'tenso'))
    await expect(chip(canvas, 'tenso')).toHaveAttribute('data-state', 'exclude')
    await expect(
      canvas.getByRole('status', { name: 'Filtros' }),
    ).toHaveTextContent('{"moods":{"leve":"include","tenso":"exclude"}}')
  },
}

export const EmptyDark: Story = { decorators: [dark] }

/** A request with Só de leve and pra rir, and Nada de sombrio: the
 * switch comes on. */
export const OnlyThese: Story = {
  args: {
    chosen: ['leve'],
    start: {
      moods: { leve: 'include', 'pra rir': 'include', sombrio: 'exclude' },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('switch', { name: REQUEST_STEPS.clima.only }),
    ).toHaveAttribute('aria-checked', 'true')
    await expect(chip(canvas, 'pra rir')).toHaveAttribute(
      'data-state',
      'include',
    )
    await expect(chip(canvas, 'sombrio')).toHaveAttribute(
      'data-state',
      'exclude',
    )
  },
}

export const OnlyTheseDark: Story = { ...OnlyThese, decorators: [dark] }
