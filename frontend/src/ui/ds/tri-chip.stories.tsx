// The three-state chip: free, mine (included), taken (excluded) (#986).
import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { nextTriState, type TriState } from './filter-state'
import { dark, light } from './theme-frame'
import { TriChip } from './tri-chip'

const meta = {
  title: 'Design system/Tri chip',
  parameters: { axe: true, tapTargets: true },
  component: TriChip,
  args: { label: 'Drama', state: 'none', count: 1284, onCycle: fn() },
  decorators: [light],
} satisfies Meta<typeof TriChip>

export default meta

type Story = StoryObj<typeof meta>

export const Nothing: Story = {}

export const Included: Story = {
  args: { state: 'include' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: /Drama.*incluído/ }),
    ).toBeVisible()
  },
}

export const Excluded: Story = { args: { state: 'exclude', label: 'Terror' } }

function Cycling() {
  const [state, setState] = useState<TriState>('none')
  return (
    <TriChip
      label="Comédia"
      state={state}
      onCycle={() => setState(nextTriState(state))}
    />
  )
}

/** A tap moves it along: nothing, included, excluded, nothing. */
export const Tapping: Story = {
  render: () => <Cycling />,
  play: async ({ canvasElement }) => {
    const chip = within(canvasElement).getByRole('button')
    await userEvent.click(chip)
    await expect(chip.dataset.state).toBe('include')
    await userEvent.click(chip)
    await expect(chip.dataset.state).toBe('exclude')
    await userEvent.click(chip)
    await expect(chip.dataset.state).toBe('none')
  },
}

export const ThreeDark: Story = {
  decorators: [dark],
  render: () => (
    <div className="flex flex-wrap gap-2">
      <TriChip label="Drama" state="include" onCycle={() => {}} />
      <TriChip label="Comédia" state="none" onCycle={() => {}} />
      <TriChip label="Terror" state="exclude" onCycle={() => {}} />
    </div>
  ),
}
