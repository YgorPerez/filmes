// Já vi, mas reveria on a Cartaz card (#401): folded behind a link, then a
// pill per Presente; marking one takes her Já vi off.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { MODEL } from './billboard.fixture'
import type { FilmMarks } from './billboard-marks'
import { RewatchMarks } from './billboard-rewatch'

const NO_MARKS: FilmMarks = {
  seen: [],
  rewatch: [],
  ratings: {},
  thoughts: {},
  swap: false,
  swapWhy: null,
  never: false,
  stars: 0,
  comment: '',
}

/** The row with its marks held here, as the Cartaz holds them. */
function Held(props: Parameters<typeof RewatchMarks>[0]) {
  const [marks, setMarks] = useState(props.marks)
  return (
    <>
      <RewatchMarks {...props} marks={marks} onChange={setMarks} />
      <output>{`já vi: ${marks.seen.join(', ')}`}</output>
    </>
  )
}

const meta = {
  title: 'Cartaz/Já vi, mas reveria',
  component: RewatchMarks,
  args: {
    film: MODEL.films[0]!,
    people: MODEL.attendees,
    marks: NO_MARKS,
    onChange: () => undefined,
  },
  render: (args) => <Held {...args} />,
} satisfies Meta<typeof RewatchMarks>

export default meta

type Story = StoryObj<typeof meta>

export const Folded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: 'Já vi, mas reveria…' }),
    )
    const iara = canvas.getByRole('button', { name: 'Iara reveria' })
    await userEvent.click(iara)
    await expect(iara).toHaveAttribute('aria-pressed', 'true')
  },
}

export const MarkedOverSeen: Story = {
  args: {
    marks: { ...NO_MARKS, seen: ['bruno', 'iara'], rewatch: [] },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: 'Já vi, mas reveria…' }),
    )
    await userEvent.click(canvas.getByRole('button', { name: 'Iara reveria' }))
    await expect(canvas.getByText('já vi: bruno')).toBeVisible()
  },
}

export const Open: Story = {
  args: { marks: { ...NO_MARKS, rewatch: ['iara'] } },
}
