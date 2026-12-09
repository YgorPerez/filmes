import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { EvidenceKey, EvidenceLine, StrengthMark } from './evidence-line'
import { dark, light } from './theme-decorators'

// The lines of "Por que" (#990): the Força in amber dots and in words.

function Lines() {
  return (
    <div className="flex flex-col gap-3">
      <EvidenceKey />
      <ul
        aria-label="Por que pode ser para você"
        className="flex flex-col gap-3"
      >
        <EvidenceLine strength="strong" source="Letterboxd do Bruno">
          deu 10 de 10 a Cais (2010), da mesma série
        </EvidenceLine>
        <EvidenceLine strength="moderate">
          3 pessoas de gosto parecido deram 9,6 de 10 em média a este filme
        </EvidenceLine>
        <EvidenceLine strength="weak" against>
          deu 4 de 10 a O Farol de Areia (2012), também de Helena Prado
        </EvidenceLine>
      </ul>
    </div>
  )
}

const meta = {
  title: 'Design system/Evidence line',
  parameters: { axe: true },
  component: Lines,
  decorators: [light],
} satisfies Meta<typeof Lines>

export default meta

type Story = StoryObj<typeof meta>

export const Strengths: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByRole('img', { name: 'Força forte' })).toBeVisible()
    await expect(page.getByText('pesa contra')).toBeVisible()
    // The key says the dots in words, once (#1034).
    await expect(page.getByText('moderada')).toBeVisible()
    await expect(page.getByText('Fonte: Letterboxd do Bruno')).toBeVisible()
  },
}

export const StrengthsDark: Story = { decorators: [dark] }

/** The mark alone, as the Cartaz and a Pessoa's Declarados draw it
 * (#1216): every level, a guess with no dot, and one against the film. */
export const Marks: Story = {
  render: () => (
    <p className="flex items-center gap-4">
      <StrengthMark strength="strong" />
      <StrengthMark strength="moderate" />
      <StrengthMark strength="weak" />
      <StrengthMark strength="guess" />
      <StrengthMark strength="strong" against />
    </p>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      page.getByRole('img', { name: 'Força palpite' }),
    ).toHaveAttribute('data-level', '0')
    await expect(
      page.getAllByRole('img', { name: 'Força forte' }),
    ).toHaveLength(2)
  },
}
