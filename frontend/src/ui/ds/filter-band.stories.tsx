import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FilterBand } from './filter-band'
import { sampleLabel } from './sample-films'
import { dark, light } from './theme-decorators'

const meta = {
  title: 'Design system/Filter band',
  parameters: { axe: true, tapTargets: true },
  component: FilterBand,
  args: {
    filters: {
      genre: { Drama: 'include', Terror: 'exclude' },
      country: { Brasil: 'include' },
    },
    labelOf: sampleLabel,
    onChange: fn(),
    onOpen: fn(),
  },
  decorators: [light],
} satisfies Meta<typeof FilterBand>

export default meta

type Story = StoryObj<typeof meta>

/** A tap on a value takes it out. */
export const Active: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Tirar sem Terror' }),
    )
    await expect(args.onChange).toHaveBeenCalledWith({
      genre: { Drama: 'include' },
      country: { Brasil: 'include' },
    })
  },
}

/** The filters that are no list's value have a chip too (#1102). */
export const WithOthers: Story = {
  args: {
    filters: { genre: { Drama: 'include' } },
    others: [
      { key: 'visto', label: 'Não vi' },
      { key: 'nota', label: 'Nota 8+' },
    ],
    onRemoveOther: fn(),
  },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Tirar Nota 8+' }),
    )
    await expect(args.onRemoveOther).toHaveBeenCalledWith('nota')
  },
}

export const NoneOn: Story = { args: { filters: {} } }

export const ActiveDark: Story = { decorators: [dark] }
