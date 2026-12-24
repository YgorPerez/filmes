import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { NewSession } from '../new-session'
import { onScreen } from './screen.fixture'
import {
  LISTS,
  MOODS,
  PEOPLE,
  POPULAR_TAGS,
  STALE_SESSION,
} from './session-samples.fixture'

// `/sessoes/nova`, O que assistir? (#2956, #3191): seven questions, a line of chips each, and the rows of Mais ajustes,
// which open a page of their own, with an open Sessão from before today asked about above it (#546).

export default {
  title: 'Screens/NovaSessao',
  component: NewSession,
  ...onScreen('/sessoes/nova'),
  args: {
    options: {
      people: PEOPLE,
      moods: MOODS,
      noMoods: ['tenso', 'pra chorar'],
      presets: [],
      sliders: MODEL.panelSliders,
      popularTags: POPULAR_TAGS,
      lists: LISTS,
      today: null,
    },
    search: null,
    draft: null,
    stale: {
      sessions: [
        {
          id: STALE_SESSION.id,
          date: STALE_SESSION.date,
          attendees: ['bruno', 'iara'],
          tonight: null,
        },
      ],
      today: '2026-11-20',
    },
  },
} satisfies Meta<typeof NewSession>

/** "+ Alguém" opens the search for who is not a chip. */
export const Web: StoryObj<typeof NewSession> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByRole('button', { name: 'Alguém' }))
    await expect(
      await page.findByRole('combobox', { name: /^Chamar mais alguém/u }),
    ).toBeVisible()
  },
}

/** The phrase filled it: each row says what it holds. */
export const Filled: StoryObj<typeof NewSession> = {
  args: {
    draft: {
      fields: {
        attendees: ['bruno', 'iara', 'theo'],
        moods: ['leve', 'pra rir'],
        maxDuration: 120,
        minDuration: 80,
        noSlow: true,
        count: 3,
        request: 'algo leve com a Iara, até 2h',
      },
      reading: null,
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(
      await page.findByRole('button', { name: /^Limites .*nada lento/u }),
    ).toBeVisible()
    await expect(
      page.getByRole('button', { name: /^Ajuste fino da lista lista de 3/u }),
    ).toBeVisible()
  },
}

/** A row opens its page, over the rest and with Recomendar in sight; Voltar
 * goes back to the row, which says what she set. */
export const Page: StoryObj<typeof NewSession> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(
      await page.findByRole('button', { name: /^Limites/u }),
    )
    const limits = within(await page.findByRole('dialog', { name: 'Limites' }))
    await expect(
      limits.getByRole('button', { name: 'Recomendar' }),
    ).toBeVisible()
    await userEvent.click(limits.getByRole('checkbox', { name: 'Nada triste' }))
    await userEvent.click(limits.getByRole('button', { name: 'Voltar' }))
    const row = await page.findByRole('button', {
      name: /^Limites .*nada triste/u,
    })
    await waitFor(() => expect(row).toHaveFocus())
    await userEvent.click(row)
  },
}

/** Anime asks once more, and starts at Série (#3190). */
export const Anime: StoryObj<typeof NewSession> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const kind = await page.findByRole('radiogroup', {
      name: 'O que vai ser?',
    })
    await userEvent.click(within(kind).getByRole('radio', { name: 'Anime' }))
    const which = await page.findByRole('radiogroup', {
      name: 'Anime em série ou em filme?',
    })
    await expect(
      within(which).getByRole('radio', { name: 'Série' }),
    ).toBeChecked()
    await expect(page.getByText('anime, série', { exact: false })).toBeVisible()
  },
}

/** Refused for a field of a row: its page opens on it. */
export const Refused: StoryObj<typeof NewSession> = {
  args: { refusal: 'anos' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const era = within(
      await page.findByRole('dialog', { name: 'Época, origem e prêmios' }),
    )
    await waitFor(() =>
      expect(era.getByLabelText(/^Lançado desde/u)).toHaveFocus(),
    )
    await expect(era.getByRole('alert')).toBeVisible()
  },
}
