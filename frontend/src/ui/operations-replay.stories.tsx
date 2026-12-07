// The replay of the Sessions (#553) in the admin worker (#1032): before
// asking, running, with two Sessions, with none and when the engine failed.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { OPERATIONS } from './operations.copy'
import {
  pendingReplay,
  REPLAY,
  REPLAY_RUNNING,
  replayDone,
} from './operations.fixture'
import { ReplaySection } from './operations-replay'

const meta = {
  component: ReplaySection,
  args: { initial: { state: 'idle' }, read: pendingReplay },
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

export const Running: Story = {
  args: { initial: REPLAY_RUNNING },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(OPERATIONS.replay.running),
    ).toBeVisible()
  },
}

export const TwoSessions: Story = {
  args: { initial: replayDone(REPLAY) },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('table')).toBeVisible()
  },
}

export const NoSessions: Story = {
  args: {
    initial: replayDone({
      ...REPLAY,
      sessions: [],
      summary: {
        sessions: 0,
        refusedTop5: null,
        meanVotesTop5: null,
        before1970Top5: null,
      },
    }),
  },
}

export const Failed: Story = {
  args: {
    initial: replayDone({ error: { code: 'internal', message: 'falhou' } }),
  },
}
