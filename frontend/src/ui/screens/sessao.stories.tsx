import type { Meta, StoryObj } from '@storybook/react-vite'
import { MODEL } from '../billboard.fixture'
import { SessionScreen } from '../sessions'
import { onScreen } from './screen.fixture'
import { OPEN_SESSION } from './session-samples.fixture'

// `/sessoes/$sessao`, a Sessão's Cartaz: Bruno and Iara's open one, with the
// Cartaz the component tests read (`billboard.fixture.ts`), its posters left
// out so the story asks no network for them.

export default {
  title: 'Screens/Sessao',
  component: SessionScreen,
  ...onScreen(`/sessoes/${MODEL.session}`),
  args: {
    page: {
      session: { ...OPEN_SESSION, id: MODEL.session, version: MODEL.version },
      billboard: {
        ...MODEL,
        films: MODEL.films.map((film) => ({ ...film, poster: null })),
      },
      warnings: [],
      addition: null,
    },
  },
} satisfies Meta<typeof SessionScreen>

export const Web: StoryObj<typeof SessionScreen> = {}
