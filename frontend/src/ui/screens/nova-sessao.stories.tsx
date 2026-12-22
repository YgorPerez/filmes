import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor } from 'storybook/test'
import { MODEL } from '../billboard.fixture'
import { NewSession } from '../new-session'
import { onScreen } from './screen.fixture'
import {
  MOODS,
  PEOPLE,
  POPULAR_TAGS,
  STALE_SESSION,
} from './session-samples.fixture'

// `/sessoes/nova`, Pedir filme (#1480): its first step, with an open Sessão
// from before today asked about above it (#546).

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
