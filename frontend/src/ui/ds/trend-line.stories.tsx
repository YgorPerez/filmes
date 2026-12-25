import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fireEvent, within } from 'storybook/test'
import type { StatsTrend } from '@filmes/finder/stats-trend'
import { dark, light } from './theme-decorators'
import TrendLine from './trend-line'

// The line of each month in the Estatísticas (#3494): Filmes and Séries, in both themes, and one line alone over years.

const FILMS = [6, 0, 21, 9, 4, 12]
const SHOWS = [2, 0, 3, 7, 7, 1]

const YEAR: StatsTrend = {
  title: 'Mês a mês',
  lead: null,
  lines: [
    { key: 'films', label: 'Filmes', values: FILMS },
    { key: 'shows', label: 'Séries', values: SHOWS },
  ],
  months: FILMS.map((films, i) => ({
    key: `2025-0${i + 1}`,
    said: `Mês ${i + 1}: ${films} filmes e ${SHOWS[i]} séries`,
  })),
  head: [],
  rows: [],
}

const YEARS: StatsTrend = {
  ...YEAR,
  lines: [
    {
      key: 'episodes',
      label: 'Episódios',
      values: Array.from({ length: 119 }, (_, i) => (i * 37) % 53),
    },
  ],
  months: Array.from({ length: 119 }, (_, i) => ({
    key: `${2017 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`,
    said: `Mês ${i + 1}: ${(i * 37) % 53} episódios`,
  })),
}

function Chosen({ trend }: { trend: StatsTrend }) {
  const [at, choose] = useState(trend.months.length - 1)
  return (
    <TrendLine trend={trend} name={trend.title} at={at} onChoose={choose} />
  )
}

export default {
  title: 'Design system/TrendLine',
  component: Chosen,
  args: { trend: YEAR },
  parameters: { axe: true, tapTargets: true },
} satisfies Meta<typeof Chosen>

type Story = StoryObj<typeof Chosen>

/** Opens on the last month. The slider goes to any other (its keys are the
 * browser's own, which only the e2e can press), and touching the line says
 * the month under the finger. */
export const Dark: Story = {
  decorators: [dark],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const slider = canvas.getByRole('slider', { name: 'Mês a mês' })
    const said = async (words: string) => {
      await expect(slider).toHaveAttribute('aria-valuetext', words)
      await expect(canvas.getByText(words)).toBeVisible()
    }
    await said('Mês 6: 12 filmes e 1 séries')
    await fireEvent.change(slider, { target: { value: '0' } })
    await said('Mês 1: 6 filmes e 2 séries')

    const drawing = canvasElement.querySelector('.tap-bar')!
    const { left, width, top } = drawing.getBoundingClientRect()
    await fireEvent.pointerDown(drawing, {
      buttons: 1,
      clientX: left + (width * 2) / 5 + 3,
      clientY: top + 5,
    })
    await said('Mês 3: 21 filmes e 3 séries')
    // Only passing over it, with no button down, changes nothing.
    await fireEvent.pointerMove(drawing, {
      buttons: 0,
      clientX: left,
      clientY: top + 5,
    })
    await said('Mês 3: 21 filmes e 3 séries')
  },
}

export const Light: Story = { decorators: [light] }

/** Ten years in one line: it names a few of the months, all of them inside
 * the drawing. */
export const Years: Story = {
  args: { trend: YEARS },
  play: async ({ canvasElement }) => {
    const names = within(canvasElement).getAllByText(/^jan \d{4}$/)
    await expect(names.map((name) => name.textContent)).toEqual([
      'jan 2017',
      'jan 2019',
      'jan 2021',
      'jan 2023',
      'jan 2025',
    ])
    const page = canvasElement.getBoundingClientRect()
    for (const name of names)
      await expect(name.getBoundingClientRect().right).toBeLessThanOrEqual(
        page.right,
      )
  },
}
