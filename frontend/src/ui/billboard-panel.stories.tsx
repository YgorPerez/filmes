// The Painel on the Cartaz (#495): the fold with the engine's sliders,
// closed and open, a slider whose default is an end step, and the line on
// top, shown only while a step is off its default.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, fn, userEvent, within } from 'storybook/test'
import { BillboardPanel, BillboardPanelSummary } from './billboard-panel'
import { emptyMarks, type Marks } from './billboard-marks'
import { MODEL } from './billboard.fixture'

/** The fold with its marks held here, as the Cartaz holds them. */
function Fold({
  billboard = MODEL,
  startOpen = false,
}: {
  billboard?: typeof MODEL
  startOpen?: boolean
}) {
  const [marks, setMarks] = useState<Marks>(emptyMarks)
  const [open, setOpen] = useState(startOpen)
  return (
    <div className="max-w-[640px] rounded-card border border-rule bg-surface p-xl">
      <BillboardPanel
        billboard={billboard}
        marks={marks}
        open={open}
        onOpen={setOpen}
        onPanel={(panel) => setMarks({ ...marks, panel })}
      />
    </div>
  )
}

const meta = {
  component: Fold,
} satisfies Meta<typeof Fold>

export default meta

type Story = StoryObj<typeof meta>

/** Folded, as the Cartaz opens: a tap shows the sliders. */
export const Folded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(/Mexer no Painel/))
    await expect(
      canvas.getByRole('slider', { name: 'Conhecido ou Desconhecido' }),
    ).toBeVisible()
  },
}

/** Open, at the version's steps: the Variados starts at its left end, its
 * default. */
export const Open: Story = {
  args: { billboard: { ...MODEL, panel: { popularity: 4 } }, startOpen: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('slider', { name: 'Conhecido ou Desconhecido' }),
    ).toHaveValue('4')
    await expect(
      canvas.getByRole('slider', { name: 'Parecidos entre si ou Variados' }),
    ).toHaveValue('1')
  },
}

/** The line on top, with steps off the default. */
export const SummaryOffDefault: Story = {
  render: () => (
    <BillboardPanelSummary
      billboard={{ ...MODEL, panel: { popularity: 4, era: 5 } }}
      marks={emptyMarks()}
      onOpen={fn()}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: /^Painel:/ }),
    ).toHaveTextContent('Painel: Desconhecido · Bem clássico')
  },
}

/** Every step at its default: no line at all. */
export const SummaryAtDefault: Story = {
  render: () => (
    <div data-testid="top">
      <BillboardPanelSummary
        billboard={MODEL}
        marks={emptyMarks()}
        onOpen={fn()}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('top')).toBeEmptyDOMElement()
  },
}
