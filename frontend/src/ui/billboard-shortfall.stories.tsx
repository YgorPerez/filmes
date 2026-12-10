// The strip at the top of the Cartaz: the Falta (#357), when the similar
// films ran out or something was relaxed to fill the list (#358), then the
// Recomendação's warnings (#550), and nothing with a full list and no
// warning. The Falta is an alert (#1229); the warnings, a polite status.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { SetupStrip, ShortfallStrip } from './billboard-shortfall'
import { MODEL } from './billboard.fixture'

const meta = {
  component: ShortfallStrip,
  args: {
    billboard: {
      ...MODEL,
      shortfall:
        'Acabaram os parecidos com Esqueceram de Mim: vieram 5 dos 9 filmes pedidos.',
    },
  },
} satisfies Meta<typeof ShortfallStrip>

export default meta

type Story = StoryObj<typeof meta>

export const SimilarRanOut: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'vieram 5 dos 9 filmes pedidos',
    )
  },
}

export const Relaxed: Story = {
  args: {
    billboard: {
      ...MODEL,
      shortfall:
        'Acabaram os parecidos com Esqueceram de Mim; entraram 3 de antes de 1990.',
      films: MODEL.films.map((film) => ({
        ...film,
        outsideRequest: 'de 1987',
      })),
    },
  },
  // A card came in from outside the request: the alert says they are
  // marked (#1229).
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'Cada um está marcado como fora do pedido.',
    )
  },
}

export const Warnings: Story = {
  args: {
    billboard: {
      ...MODEL,
      shortfall: 'Só 4 filmes passaram nas Restrições, dos 10 pedidos.',
      warnings: [
        'Lopo tem o Veto "nunca vê romance", mas o pedido é romântico: o Veto não vale nesta Recomendação',
      ],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'o Veto não vale nesta Recomendação',
    )
  },
}

export const FullList: Story = {
  args: { billboard: MODEL },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('alert')).toBeNull()
    await expect(within(canvasElement).queryByRole('status')).toBeNull()
  },
}

const NO_KEY =
  'TMDB sem chave de API (defina FILMES_TMDB_CHAVE); os filmes saem sem capa, sem título em português e sem sinopse'

/** A warning about the server's setup is not on top: the strip at the
 * Cartaz's foot says it (#1407). */
export const SetupAtTheFoot: Story = {
  args: { billboard: { ...MODEL, warnings: [NO_KEY] } },
  render: (args) => (
    <>
      <ShortfallStrip {...args} />
      <SetupStrip {...args} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const statuses = within(canvasElement).getAllByRole('status')
    await expect(statuses).toHaveLength(1)
    await expect(statuses[0]).toHaveTextContent(
      'Capas e sinopses voltam daqui a pouco.',
    )
  },
}
