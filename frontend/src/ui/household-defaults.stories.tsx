// A Casa's Padrões (#489): the line of what a Session from the Casa marks,
// and the folded form that changes it.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { DJ_PANEL } from './dj-panel.copy'
import { ERA, POPULARITY } from './dj-panel.fixture'
import { HOUSEHOLD_DEFAULTS } from './household-defaults.copy'
import { HouseholdDefaultsSection } from './household-defaults'

const CHOICES = {
  moods: ['leve', 'pra rir', 'tenso', 'conhecido'],
  noMoods: ['leve', 'pra rir', 'tenso', 'assustador'],
  sliders: [POPULARITY, ERA],
}

const meta = {
  component: HouseholdDefaultsSection,
  args: {
    slug: 'casa-do-bruno',
    defaults: {
      moods: ['leve'],
      noMoods: ['assustador'],
      child: 0,
      maxDuration: 110,
      noSad: true,
    },
    choices: CHOICES,
  },
} satisfies Meta<typeof HouseholdDefaultsSection>

export default meta

type Story = StoryObj<typeof meta>

export const Defaults: Story = {
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText(
        'leve · nada assustador · com criança · até 1h50 · nada triste',
      ),
    ).toBeVisible()
    await userEvent.click(canvas.getByText(HOUSEHOLD_DEFAULTS.edit))
    const save = canvas.getByRole('button', {
      name: HOUSEHOLD_DEFAULTS.submit,
    })
    await expect(save).toBeVisible()
    await expect(save.getBoundingClientRect().height).toBeGreaterThanOrEqual(44)
    const climas = within(canvas.getByRole('group', { name: 'Clima' }))
    await expect(climas.getByRole('button', { name: /^leve/ })).toHaveAttribute(
      'data-state',
      'include',
    )
    await expect(
      climas.getByRole('button', { name: /^assustador/ }),
    ).toHaveAttribute('data-state', 'exclude')
  },
}

/** The Painel's steps (#505) lead the line, and each slider starts at the
 * Casa's step. */
export const WithPanel: Story = {
  args: { defaults: { moods: ['leve'], panel: { popularity: 4, era: 5 } } },
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('Desconhecido · Bem clássico · leve'),
    ).toBeVisible()
    await userEvent.click(canvas.getByText(HOUSEHOLD_DEFAULTS.edit))
    // The Painel is Nova Sessão's (#1040): "Ajustar o Painel" opens it.
    await userEvent.click(canvas.getByRole('link', { name: DJ_PANEL.adjust }))
    const sliders = within(
      await within(document.body).findByRole('region', {
        name: DJ_PANEL.title,
      }),
    ).getAllByRole('slider')
    await expect(sliders[0]).toHaveValue('4')
    await expect(sliders[1]).toHaveValue('5')
  },
}

export const None: Story = { args: { defaults: {} } }

/** With Serviços, Só o que temos can be a default (#500). */
export const OnlyOurs: Story = {
  args: { defaults: { noSad: true, onlyOurs: {} }, hasServices: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByText('nada triste · só no que vocês têm'),
    ).toBeVisible()
  },
}

export const Saved: Story = { args: { saved: true } }

/** A refusal opens the form, to fix it. */
export const Refused: Story = {
  args: { refusal: 'anos' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('button', { name: HOUSEHOLD_DEFAULTS.submit }),
    ).toBeVisible()
  },
}

export const Unavailable: Story = { args: { choices: null } }
