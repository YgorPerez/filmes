// "Como chegamos nisso" (#651): the panel with the Calibração, without it
// (few Notas) and with no taste neighbour; then the "previsto" line whose
// name opens it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { Predicted } from './billboard-evidence'
import {
  ExplainedPredicted,
  PredictionBreakdownPanel,
} from './prediction-breakdown'
import {
  PredictionBreakdownLoader,
  type LoadPredictionBreakdown,
} from './prediction-breakdown-loader'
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
    // Whoever looks is told how her number came about.
    for (const line of [
      '12 de 50 pessoas de gosto parecido deram nota a este filme.',
      'Na sua escala, dariam de 6,1 a 9,3; no meio, 8,0.',
      'Cada uma tem por volta de 23 filmes em comum com você.',
      'Antes da Calibração: 8,1 · depois: 7,5',
      // How sure the number is, and the order it gives Explorar (#1702).
      'Confiança: 49%. É a chance de a sua nota ficar a até 1 ponto desta',
      // How far the prediction misses her own Notas (#1723).
      'e cai quando a previsão erra as suas notas (nos filmes a que você deu nota, ela erra 1,5 em média).',
      'Nota segura: 6,0, a prevista descontada a dúvida.',
    ])
      await expect(canvasElement).toHaveTextContent(line)
  },
}

/** Another Presente is named, and nothing calibrates. */
export const WithoutCalibration: Story = {
  args: { breakdown: FEW_RATINGS, who: 'Iara' },
  play: async ({ canvasElement }) => {
    for (const line of [
      'Na escala de Iara, todas dariam 7,2.',
      'em comum com Iara.',
      'Sem filmes de Iara para comparar, fica a nota dos vizinhos.',
      'Confiança: 97%. É a chance de a nota de Iara ficar a até 1 ponto desta',
    ])
      await expect(canvasElement).toHaveTextContent(line)
  },
}

const shifted = (shift: number, films: number) => ({
  ...WITH_CALIBRATION,
  prediction: {
    ...WITH_CALIBRATION.prediction!,
    calibration: { films, shift },
  },
})

/** The neighbours rate lower: the Calibração adds. */
export const NeighboursRateLower: Story = {
  args: { breakdown: shifted(0.4, 30), who: 'Rosa' },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(
      'Os vizinhos de Rosa dão notas mais baixas que Rosa: somamos 0,4.',
    )
  },
}

/** They agree: the Calibração holds. */
export const NeighboursAgree: Story = {
  args: { breakdown: shifted(0.01, 1), who: 'Rosa' },
  play: async ({ canvasElement }) => {
    await expect(canvasElement).toHaveTextContent(
      'Com 1 filme para comparar, a Calibração não mexe nesta nota.',
    )
  },
}

export const NoNeighbours: Story = {
  args: { breakdown: NO_NEIGHBOURS, who: 'Teo' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(
        'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
      ),
    ).toBeVisible()
  },
}

const ENTRIES = [
  { slug: 'ygor', label: 'Você', text: '7,5' },
  { slug: 'iara', label: 'Iara', text: '7,2' },
]
const LOAD = fn<LoadPredictionBreakdown>((person) =>
  Promise.resolve(person === 'ygor' ? WITH_CALIBRATION : FEW_RATINGS),
)

/** The line on the card: a name opens her panel. */
export const OnTheLine: Story = {
  beforeEach: () => {
    LOAD.mockClear()
  },
  render: () => (
    <ExplainedPredicted
      title="previsto"
      entries={ENTRIES}
      film="tt9000601"
      load={LOAD}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // One Presente's panel at a time, loading as it opens.
    await expect(LOAD).not.toHaveBeenCalled()
    const you = canvas.getByRole('button', {
      name: 'Você 7,5: como chegamos nisso',
    })
    await userEvent.click(you)
    await expect(you).toHaveAttribute('aria-expanded', 'true')
    await expect(await canvas.findByText('Como chegamos nisso')).toBeVisible()
    await canvas.findByText(/descontamos 0,7/)
    await expect(LOAD).toHaveBeenCalledWith('ygor', 'tt9000601')
    const iara = canvas.getByRole('button', {
      name: 'Iara 7,2: como chegamos nisso',
    })
    await userEvent.click(iara)
    await canvas.findByText(/Na escala de Iara/)
    await expect(canvas.queryByText(/descontamos/)).toBeNull()
    await userEvent.click(iara)
    await expect(canvas.queryByText('Como chegamos nisso')).toBeNull()
  },
}

const cannotLoad: Story['play'] = async ({ canvasElement }) => {
  const canvas = within(canvasElement)
  await expect(canvas.getByText('previsto')).toBeVisible()
  await userEvent.click(
    canvas.getByRole('button', { name: 'Você 7,5: como chegamos nisso' }),
  )
  await expect(
    await canvas.findByText('Não deu para carregar a conta agora.'),
  ).toBeVisible()
}

/** The server gives no breakdown: the panel says so. */
export const Refused: Story = {
  render: () => (
    <ExplainedPredicted
      title="previsto"
      entries={ENTRIES}
      film="tt9000601"
      load={() => Promise.resolve(null)}
    />
  ),
  play: cannotLoad,
}

/** The request fails: the same words. */
export const Offline: Story = {
  render: () => (
    <ExplainedPredicted
      title="previsto"
      entries={ENTRIES}
      film="tt9000601"
      load={() => Promise.reject(new Error('offline'))}
    />
  ),
  play: cannotLoad,
}

const PEOPLE = [
  {
    slug: 'ygor',
    name: 'Ygor',
    label: 'Você',
    initial: 'Y',
    color: 1,
    owner: true,
  },
]
const RATINGS = [{ person: 'ygor', value: 7.47, text: '7,5', raters: 12 }]

/** The card's "previsto" opens the panel where the page gives a loader. */
export const CardWithLoader: Story = {
  render: () => (
    <PredictionBreakdownLoader value={() => Promise.resolve(WITH_CALIBRATION)}>
      <Predicted ratings={RATINGS} people={PEOPLE} film="tt9000601" />
    </PredictionBreakdownLoader>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Você 7,5: como chegamos nisso',
      }),
    ).toBeVisible()
  },
}

/** Without one, it keeps the hint. */
export const CardWithoutLoader: Story = {
  render: () => (
    <Predicted ratings={RATINGS} people={PEOPLE} film="tt9000601" />
  ),
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: 'Você: pela nota de 12 pessoas de gosto parecido',
      }),
    ).toBeVisible()
  },
}
