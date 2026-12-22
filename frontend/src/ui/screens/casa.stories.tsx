import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import { HouseholdScreen } from '../household'
import {
  CONFIGURED_HOUSEHOLD,
  DEFAULT_CHOICES,
  HOUSEHOLD,
} from './household-samples.fixture'
import { HOUSEHOLD_STATS } from './people-stats-samples.fixture'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/casas/casa-do-bruno`, the Casa do Bruno's page (#487): its members, its
// Padrões, its Coleção and Lista, and its Estatísticas.

export default {
  title: 'Screens/Casa',
  component: HouseholdScreen,
  ...onScreen('/casas/casa-do-bruno'),
  args: {
    household: HOUSEHOLD,
    self: STORY_OWNER.person,
    defaults: { choices: DEFAULT_CHOICES },
    collection: { films: [] },
    list: { section: { films: [] } },
    stats: HOUSEHOLD_STATS,
  },
} satisfies Meta<typeof HouseholdScreen>

const isOpen = (canvas: HTMLElement, name: string) =>
  within(canvas)
    .getByRole('region', { name })
    .querySelector('details')!
    .hasAttribute('open')

/** "Pôr na Casa" stands on the select's line, and what she sets once is
 * folded. */
export const Web: StoryObj<typeof HouseholdScreen> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const select = canvas.getByLabelText('Pessoa').getBoundingClientRect()
    const add = canvas
      .getByRole('button', { name: 'Pôr na Casa' })
      .getBoundingClientRect()
    await expect(add.top).toBeCloseTo(select.top, 0)
    await expect(add.height).toBeCloseTo(select.height, 0)
    for (const name of [
      'Acesso compartilhado',
      'Tradução de legendas',
      'Legendas do OpenSubtitles',
    ])
      await expect(isOpen(canvasElement, name)).toBe(false)
  },
}

/** Every service set up and a TV paired. */
export const Configured: StoryObj<typeof HouseholdScreen> = {
  args: { household: CONFIGURED_HOUSEHOLD },
}

/** The TVs' address still leads to them: with none, to the way to connect
 * one, inside Acesso compartilhado, which opens. */
export const LinkedToTvs: StoryObj<typeof HouseholdScreen> = {
  ...onScreen('/casas/casa-do-bruno#tvs'),
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(isOpen(canvasElement, 'Acesso compartilhado')).toBe(true),
    )
    await expect(
      within(canvasElement).getByRole('link', { name: 'Conectar uma TV' }),
    ).toHaveAttribute('id', 'tvs')
    await expect(isOpen(canvasElement, 'Tradução de legendas')).toBe(false)
  },
}

/** A key DeepL refused: its section comes back open, to try again. */
export const RefusedKey: StoryObj<typeof HouseholdScreen> = {
  args: { refusal: 'deepl-recusado' },
  play: async ({ canvasElement }) => {
    await expect(isOpen(canvasElement, 'Tradução de legendas')).toBe(true)
    await expect(isOpen(canvasElement, 'Legendas do OpenSubtitles')).toBe(false)
  },
}
