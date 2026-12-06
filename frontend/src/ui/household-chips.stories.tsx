// The Casas on Nova Sessão (#489): a chip per Casa with its members and
// Padrões, and the one chosen kept for the Session, with "Sem Casa".
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { POPULARITY } from './dj-panel.fixture'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { HouseholdChips } from './household-chips'

const meta = {
  component: HouseholdChips,
  args: {
    busy: false,
    sliders: [POPULARITY],
    households: [
      {
        household: 'casa-do-bruno',
        name: 'Casa do Bruno',
        members: ['bruno', 'iara', 'teo'],
        memberNames: ['Bruno', 'Iara', 'Teo'],
        defaults: {
          moods: ['leve'],
          noSad: true,
          maxDuration: 120,
          panel: { popularity: 4 },
        },
        services: [],
      },
      {
        household: 'volei',
        name: 'Vôlei de domingo',
        members: ['bruno', 'vera'],
        memberNames: ['Bruno', 'Vera'],
        defaults: {},
        services: [],
      },
    ],
  },
} satisfies Meta<typeof HouseholdChips>

export default meta

type Story = StoryObj<typeof meta>

export const Choices: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const chip = canvas.getByRole('button', { name: 'Casa do Bruno' })
    await expect(chip).toBeEnabled()
    await expect(chip.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    await expect(
      canvas.getByText(
        'Bruno, Iara, Teo · Desconhecido · leve · até 2h · nada triste',
      ),
    ).toBeVisible()
  },
}

export const Chosen: Story = {
  args: { chosen: 'casa-do-bruno' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Casa do Bruno' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(
      canvas.getByRole('button', { name: HOUSEHOLD_DEFAULTS.chips.clear }),
    ).toBeVisible()
  },
}
