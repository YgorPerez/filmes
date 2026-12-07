// The reply: the acrescentar box with the Clima chips and the bar with
// Enviar and the status line.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { MODEL } from './billboard.fixture'
import type { Marks } from './billboard-marks'
import { ReplyBar, ReplyBox } from './billboard-reply'

const NO_MARKS: Marks = { addition: '', moods: null, panel: null, films: {} }

/** The box with its marks held here, as the Cartaz holds them. */
function Box({ kept }: { kept: boolean | null }) {
  const [marks, setMarks] = useState(NO_MARKS)
  return (
    <form>
      <ReplyBox
        billboard={MODEL}
        marks={marks}
        kept={kept}
        onAddition={(addition) => setMarks({ ...marks, addition })}
        onMoods={(moods) => setMarks({ ...marks, moods })}
      />
    </form>
  )
}

const meta = {
  component: ReplyBar,
  args: {
    summary: '1 Trocar e 1 Já vi',
    message: '',
  },
} satisfies Meta<typeof ReplyBar>

export default meta

type Story = StoryObj<typeof meta>

export const AdditionBox: Story = {
  render: () => <Box kept />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const field = canvas.getByRole('textbox')
    await userEvent.type(field, 'chegou a Ana')
    await expect(field).toHaveValue('chegou a Ana')
    // "Responder" reads at a heading's step, and the Clima fold opens.
    await expect(
      canvas.getByRole('heading', { level: 2, name: 'Responder' }),
    ).toBeVisible()
    await userEvent.click(canvas.getByText('Mudar o clima (refaz a lista)'))
    await expect(canvas.getByRole('group', { name: /^Clima/u })).toBeVisible()
  },
}

export const AdditionBoxNotKept: Story = { render: () => <Box kept={false} /> }

/** Before the page hydrates the line holds its place, unseen (#984). */
export const AdditionBoxHydrating: Story = {
  render: () => <Box kept={null} />,
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(/fica guardado neste navegador/u),
    ).not.toBeVisible()
  },
}

export const Bar: Story = {}

/** Nothing marked yet: Enviar is off (#934), and the line says what to
 * mark. */
export const BarNothingMarked: Story = {
  args: { summary: '', ready: false },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Enviar' }),
    ).toBeDisabled()
  },
}

export const BarWithStatus: Story = { args: { message: 'Nada marcado ainda.' } }

export const BarSending: Story = {
  args: { sending: true },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Enviando…' }),
    ).toBeVisible()
  },
}

/** Another Clima, in bold, since it redoes the whole list. */
export const BarWithClima: Story = {
  args: { summary: '1 Trocar', moods: ['leve', 'pra rir'] },
}
