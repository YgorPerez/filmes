// "Como chegamos nisso" (#651): the panel with the Calibração, without it
// (few Notas) and with no taste neighbour; then the "previsto" line whose
// name opens it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import {
  ExplainedPredicted,
  PredictionBreakdownPanel,
} from './prediction-breakdown'
import {
  FEW_RATINGS,
  NO_NEIGHBOURS,
  WITH_CALIBRATION,
} from './prediction-breakdown.fixture'

const meta = {
  component: PredictionBreakdownPanel,
  args: { breakdown: WITH_CALIBRATION, who: 'Você' },
} satisfies Meta<typeof PredictionBreakdownPanel>

export default meta

type Story = StoryObj<typeof meta>

export const WithCalibration: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(
        'Seus vizinhos dão notas mais altas que você: descontamos 0,7.',
      ),
    ).toBeVisible()
  },
}

export const WithoutCalibration: Story = {
  args: { breakdown: FEW_RATINGS, who: 'Iara' },
}

export const NoNeighbours: Story = {
  args: { breakdown: NO_NEIGHBOURS, who: 'Teo' },
}

/** The line on the card: a name opens her panel. */
export const OnTheLine: Story = {
  render: () => (
    <ExplainedPredicted
      title="previsto"
      entries={[
        { slug: 'ygor', label: 'Você', text: '7,5' },
        { slug: 'iara', label: 'Iara', text: '7,2' },
      ]}
      film="tt9000601"
      load={(person) =>
        Promise.resolve(person === 'ygor' ? WITH_CALIBRATION : FEW_RATINGS)
      }
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(
      canvas.getByRole('button', { name: 'Você 7,5: como chegamos nisso' }),
    )
    await expect(await canvas.findByText('Como chegamos nisso')).toBeVisible()
  },
}
