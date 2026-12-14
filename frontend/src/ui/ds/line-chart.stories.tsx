// A line per Presente (#611): Satisfação over the last Sessions.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { LineChart } from './line-chart'

const person = (color: number, name: string) => ({
  color,
  initial: name[0] ?? '',
  name,
})

const meta = {
  component: LineChart,
  parameters: { axe: true },
  args: {
    caption: 'Satisfação nas últimas Sessões',
    head: 'Sessão',
    labels: ['12/9', '26/9', '10/10', '24/10', '7/11', '21/11', '5/12'],
    max: 1,
    format: (value: number) => `${Math.round(value * 100)}%`,
    series: [
      {
        person: person(1, 'Bruno'),
        values: [0.6, 0.7, 0.65, null, 0.8, 0.9, 0.85],
      },
      {
        person: person(2, 'Vera'),
        values: [0.9, 0.85, 0.7, 0.6, 0.55, 0.7, 0.75],
      },
      {
        person: person(3, 'Iara'),
        values: [null, null, 0.4, 0.5, 0.45, 0.6, 0.5],
      },
    ],
  },
} satisfies Meta<typeof LineChart>

export default meta

type Story = StoryObj<typeof meta>

export const Satisfaction: Story = {
  play: async ({ canvasElement }) => {
    const table = within(canvasElement).getByRole('table', {
      name: 'Satisfação nas últimas Sessões',
    })
    await expect(within(table).getAllByText('90%')).toHaveLength(2)
    await expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
      window.innerWidth,
    )
  },
}

/** One Presente, one point: her initial alone. */
export const OnePoint: Story = {
  args: {
    labels: ['5/12'],
    series: [{ person: person(4, 'Quim'), values: [0.5] }],
  },
}
