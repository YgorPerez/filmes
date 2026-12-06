// The replay of the Sessions (#553): before asking, with two Sessions, with
// none and when the engine failed.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { OPERATIONS } from './operations.copy'
import { REPLAY } from './operations.fixture'
import { ReplaySection } from './operations-replay'

const meta = {
  component: ReplaySection,
  args: { replay: null },
} satisfies Meta<typeof ReplaySection>

export default meta

type Story = StoryObj<typeof meta>

export const NotAsked: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', {
        name: OPERATIONS.replay.run,
      }),
    ).toBeVisible()
  },
}

export const TwoSessions: Story = {
  args: { replay: REPLAY },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('table')).toBeVisible()
  },
}

export const NoSessions: Story = {
  args: {
    replay: {
      ...REPLAY,
      sessions: [],
      summary: {
        sessions: 0,
        refusedTop5: null,
        meanVotesTop5: null,
        before1970Top5: null,
      },
    },
  },
}

export const Failed: Story = {
  args: { replay: { error: { code: 'internal', message: 'falhou' } } },
}
