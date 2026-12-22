import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect } from 'storybook/test'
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

/** A night for two: "Por que para nós" keeps a button's height beside the
 * poster (#2832). */
export const SharedReason: StoryObj<typeof SessionScreen> = {
  play: async ({ canvas }) => {
    const [button] = canvas.getAllByRole('button', { name: 'Por que para nós' })
    await expect(button!.getBoundingClientRect().height).toBeLessThan(60)
  },
}
