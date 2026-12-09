// The Casas at the top of "Quem vai assistir?" (#489, #1156): a pill per
// Casa, and the one chosen kept for the Session with its Padrões in a line
// and "Sem Casa".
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
    await expect(chip).toHaveAttribute('aria-pressed', 'false')
    await expect(
      canvas.getByRole('group', { name: HOUSEHOLD_DEFAULTS.chips.title }),
    ).toBeVisible()
    await expect(canvas.getByText(HOUSEHOLD_DEFAULTS.chips.lead)).toBeVisible()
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
    await expect(
      canvas.getByText(
        'Começando da Casa do Bruno · Desconhecido · leve · até 2h · nada triste',
      ),
    ).toBeVisible()
  },
}

/** A Casa with no Padrões: the pressed pill says it, with no line under
 * it (#1166). */
export const ChosenWithoutDefaults: Story = {
  args: { chosen: 'volei' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: 'Vôlei de domingo' }),
    ).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas.queryByText(/Começando da/u)).toBeNull()
  },
}
