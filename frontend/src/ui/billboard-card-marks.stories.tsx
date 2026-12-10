// The marks under a film: on the closed card, one row (#1409), Trocar,
// "Já vi ▾" (a sheet with Todos and each Presente) and the ⋯ with Nunca
// mais, then a Nota and what each one who saw it thought; in the card's
// fold (#934), the stars, the reveria and the comment.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { FilmMarksControls, FoldedMarksControls } from './billboard-card-marks'
import { MODEL } from './billboard.fixture'
import type { FilmMarks } from './billboard-marks'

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

/** The controls with their marks held here, as the Cartaz holds them. */
function Held(props: Parameters<typeof FilmMarksControls>[0]) {
  const [marks, setMarks] = useState(props.marks)
  return <FilmMarksControls {...props} marks={marks} onChange={setMarks} />
}

const meta = {
  component: FilmMarksControls,
  args: {
    film: MODEL.films[0]!,
    people: MODEL.attendees,
    marks: NO_MARKS,
    onChange: () => undefined,
    onMore: () => undefined,
  },
  render: (args) => <Held {...args} />,
} satisfies Meta<typeof FilmMarksControls>

export default meta

type Story = StoryObj<typeof meta>

export const Unmarked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const swap = canvas.getByRole('button', { name: 'Trocar' })
    await userEvent.click(swap)
    await expect(swap).toHaveAttribute('aria-pressed', 'true')
  },
}

/** "Já vi ▾" opens the sheet (#1409): Todos first, then each Presente;
 * its face counts who is marked once it closes. */
export const SeenSheet: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Já vi' }))
    const sheet = within(canvasElement.ownerDocument.body).getByRole('dialog')
    const choices = within(sheet).getAllByRole('button', { pressed: false })
    await expect(choices[0]).toHaveAccessibleName('Todos')
    await userEvent.click(within(sheet).getByRole('button', { name: 'Todos' }))
    await userEvent.click(within(sheet).getByRole('button', { name: 'Fechar' }))
    await expect(
      canvas.getByRole('button', {
        name: `Já vi · ${MODEL.attendees.length}`,
      }),
    ).toBeVisible()
  },
}

/** Nunca mais is the first item of the ⋯ (#1409). */
export const NeverAgainInMenu: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const menu = canvas.getByLabelText(/^Mais opções para /)
    await userEvent.click(menu)
    await userEvent.click(canvas.getByRole('button', { name: /^Nunca mais/ }))
    await userEvent.click(menu)
    await expect(
      canvas.getByRole('button', { name: /^Nunca mais/ }),
    ).toHaveAttribute('aria-pressed', 'true')
  },
}

/** The fold's marks (#934): the stars, Já vi, mas reveria and
 * Comentar. */
function HeldFolded(props: Parameters<typeof FoldedMarksControls>[0]) {
  const [marks, setMarks] = useState(props.marks)
  return <FoldedMarksControls {...props} marks={marks} onChange={setMarks} />
}

export const InTheFold: Story = {
  render: (args) => <HeldFolded {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const star = canvas.getByRole('button', { name: '3 de 5' })
    await userEvent.click(star)
    await expect(star).toHaveAttribute('aria-pressed', 'true')
  },
}

export const SeenWithRatings: Story = {
  args: {
    marks: {
      ...NO_MARKS,
      seen: ['bruno', 'iara'],
      ratings: { bruno: '8', iara: '6' },
      thoughts: { iara: 'lento no meio' },
    },
  },
}

export const StarsAndComment: Story = {
  render: (args) => <HeldFolded {...args} />,
  args: {
    marks: { ...NO_MARKS, stars: 4, comment: 'parece bom pra domingo' },
  },
}

/** Alone, her one option says the verb, "Já vi", and opens her note
 * (#1218). */
export const AloneOwner: Story = {
  args: { people: MODEL.attendees.slice(0, 1) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const seen = canvas.getByRole('button', { name: 'Já vi' })
    await userEvent.click(seen)
    await expect(seen).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.getByText('Sua nota')).toBeVisible()
  },
}
