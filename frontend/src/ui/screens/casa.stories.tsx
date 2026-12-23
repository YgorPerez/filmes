import { DEEPL_STATUS, OPEN_SUBTITLES } from '@filmes/finder/administration'
import type { Meta, StoryObj } from '@storybook/react-vite'
import { useQueryClient } from '@tanstack/react-query'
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

/** The services refuse what the Casa saved: their sections open by
 * themselves and say so. */
export const RefusedServices: StoryObj<typeof HouseholdScreen> = {
  args: { household: CONFIGURED_HOUSEHOLD },
  decorators: [
    function Refused(Story) {
      useQueryClient().setQueryData(['casa', 'casa-do-bruno', 'servicos'], {
        deepl: { state: 'refused' },
        opensubtitles: { state: 'refused' },
      })
      return <Story />
    },
  ],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(await canvas.findByText(DEEPL_STATUS.refused)).toBeVisible()
    await expect(await canvas.findByText(OPEN_SUBTITLES.refused)).toBeVisible()
    await expect(isOpen(canvasElement, 'Acesso compartilhado')).toBe(false)
  },
}

/** The Acesso compartilhado was not saved: its section comes back open. */
export const RefusedAccess: StoryObj<typeof HouseholdScreen> = {
  args: { refusal: 'acesso' },
  play: async ({ canvasElement }) => {
    await expect(isOpen(canvasElement, 'Acesso compartilhado')).toBe(true)
  },
}

const [PAIRED] = CONFIGURED_HOUSEHOLD.tvs ?? []

/** The QR of a device's administration opens its form with the code filled
 * in, and waits for the Dono (#3039). */
export const Approval: StoryObj<typeof HouseholdScreen> = {
  args: {
    household: CONFIGURED_HOUSEHOLD,
    approval: { device: PAIRED!.id, code: 'ADM-0123ABCDEF' },
  },
  play: async ({ canvas }) => {
    const code = canvas.getByLabelText('Código de administração')
    await expect(code).toBeVisible()
    await expect(code).toHaveValue('ADM-0123ABCDEF')
    await expect(canvas.getAllByLabelText('Código da Conta')[0]).toHaveValue('')
    await expect(
      canvas.getByRole('button', { name: 'Autorizar administração' }),
    ).toBeVisible()
  },
}

/** A QR for the Conta of someone else says whose. */
export const OtherConta: StoryObj<typeof HouseholdScreen> = {
  args: {
    household: CONFIGURED_HOUSEHOLD,
    approval: { device: PAIRED!.id, code: 'EU-0123ABCDEF', person: 'ana' },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Conta de @ana')
  },
}
