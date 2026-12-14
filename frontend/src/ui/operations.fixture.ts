import type { SessionsReplay } from '@filmes/engine'
import type { ReplayAnswer, ReplayJob } from '#/platform/operations'

/** The replay of two Sessions (#553). */
export const REPLAY: SessionsReplay = {
  date: '2026-12-06',
  sessions: [
    {
      session: '2026-11-22-iara-lorenzo',
      date: '2026-11-22',
      attendees: ['iara', 'lorenzo'],
      top5: [],
      refused: ['tt9000104', 'tt9000203', 'tt9000403'],
      refusedTop5: 3,
      meanVotesTop5: 812_400,
      before1970Top5: 0.4,
    },
    {
      session: '2026-11-29-lorenzo',
      date: '2026-11-29',
      attendees: ['lorenzo'],
      top5: [],
      refused: ['tt9000105'],
      refusedTop5: 1,
      meanVotesTop5: 1_204_000,
      before1970Top5: 0,
    },
  ],
  summary: {
    sessions: 2,
    refusedTop5: 2,
    meanVotesTop5: 1_008_200,
    before1970Top5: 0.2,
  },
}

/** A replay that finished with `result` (#1032). */
export const replayDone = (result: ReplayAnswer): ReplayJob => ({
  state: 'done',
  by: 'Bruno',
  startedAt: '2026-12-07T14:25:00.000Z',
  finishedAt: '2026-12-07T14:27:00.000Z',
  result,
})

/** A replay in the admin worker (#1032). */
export const REPLAY_RUNNING: ReplayJob = {
  state: 'running',
  by: 'Bruno',
  startedAt: '2026-12-07T14:25:00.000Z',
}
