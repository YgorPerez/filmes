import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { NewSession } from '../new-session'
import { onScreen } from './screen.fixture'
import {
  MOODS,
  PEOPLE,
  POPULAR_TAGS,
  STALE_SESSION,
} from './session-samples.fixture'

// `/sessoes/nova`, Pedir filme (#2956): who, the kind, the Clima and the time
// on one screen, the rest under Mais ajustes, with an open Sessão from before
// today asked about above it (#546).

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

export const Web: StoryObj<typeof NewSession> = {
  // Its Combobox draws its parts on demand (`ds/combobox.tsx`): the story
  // ends once they are in (hidden ones too), or they arrive while the next story draws.
  play: async ({ canvasElement }) => {
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(2),
    )
  },
}

/** The phrase filled it: the fold it is in stays open, and Mais ajustes
 * says how many are set under it. Open, each group says what it holds. */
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
      reading: {
        understood: ['Iara', 'leve', 'até 2h'],
        notUnderstood: [],
        ambiguities: [],
      },
    },
  },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByText('Mais ajustes'))
    await waitFor(() => expect(page.getByText('4 ajustes')).toBeVisible())
    await expect(
      page.getByText('ninguém viu · nada lento', { exact: false }),
    ).toBeVisible()
    // Everyone is a chip already: only the catalog's search is a combobox.
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(1),
    )
  },
}

/** Anime asks once more, and starts at Série (#3190). */
export const Anime: StoryObj<typeof NewSession> = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const kind = await page.findByRole('radiogroup', {
      name: 'Filme, série ou anime?',
    })
    await userEvent.click(within(kind).getByRole('radio', { name: 'Anime' }))
    const which = await page.findByRole('radiogroup', {
      name: 'Anime em série ou em filme?',
    })
    await expect(
      within(which).getByRole('radio', { name: 'Série' }),
    ).toBeChecked()
    await expect(page.getByText('anime, série', { exact: false })).toBeVisible()
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(2),
    )
  },
}

/** Refused for a field inside Mais ajustes: it opens on it. */
export const Refused: StoryObj<typeof NewSession> = {
  args: { refusal: 'anos' },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await waitFor(() =>
      expect(page.getByLabelText(/^Lançado desde/u)).toHaveFocus(),
    )
    const group = page.getByRole('region', { name: 'Gênero e época' })
    await expect(within(group).getByRole('alert')).toBeVisible()
    await waitFor(() =>
      expect(canvasElement.querySelectorAll('[role=combobox]')).toHaveLength(2),
    )
  },
}
