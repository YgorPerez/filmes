// What a Chromecast tells of its starts (#4328), as the contract joins it.
import {
  castStartOutcome,
  type CastHalf,
  type CastStart,
  type StartReport,
} from '@filmes/finder/playback-start'
import { tellStart } from '@filmes/finder/playback-start-report'
import { expect, test } from 'vite-plus/test'
import { receiverStarts } from './receiver-starts'

type Told = Extract<StartReport, { mode: 'cast' }>

/** A film that moves at `at` and stays, `ms` after what `from` says. */
function plays(
  starts: ReturnType<typeof receiverStarts>,
  from: number,
  at: number,
) {
  const start = tellStart(starts.open('real'), starts.send)
  start.tell({ type: 'started', trigger: 'countdown-ended', at: from })
  start.tell({ type: 'picture', moving: true, at })
  start.tell({ type: 'sound', state: 'playing', at })
  start.tell({ type: 'seen', at: at + 10_000 })
}
const last = (told: Told[], from: string) =>
  told.findLast((each) => each.from === from)?.half

test('the next episode begins on the TV, which tells both halves of it exactly', () => {
  const told: Told[] = []
  const got = { id: 'c'.repeat(32), message: { sent: 10, received: 90_000 } }
  const starts = receiverStarts(got, (report) => told.push(report as Told))
  plays(starts, 90_000, 94_000)
  expect(new Set(told.map(({ id, from }) => id + from))).toEqual(
    new Set([got.id + 'receiver']),
  )
  expect(last(told, 'receiver')).toMatchObject({ got: [got.message] })

  told.length = 0
  plays(starts, 5_000_000, 5_008_000)
  expect(told[0]!.id).not.toBe(got.id)
  expect(new Set(told.map(({ id }) => id)).size).toBe(1)
  const joined = () =>
    castStartOutcome({
      sender: last(told, 'sender') as CastStart['sender'],
      receiver: last(told, 'receiver') as CastHalf,
    })
  expect(joined()).toMatchObject({
    verdict: 'passed',
    startMs: 8000,
    startByMs: 8000,
  })
  told.length = 0
  plays(starts, 9_000_000, 9_008_001)
  expect(joined()).toMatchObject({ verdict: 'missed', reason: 'slow' })
})

test('a film from a page of before goes as a half alone, which proves nothing', () => {
  const told: Told[] = []
  const starts = receiverStarts(undefined, (report) =>
    told.push(report as Told),
  )
  plays(starts, 0, 3000)
  expect(told.every(({ from }) => from === 'receiver')).toBe(true)
  expect(last(told, 'receiver')).not.toHaveProperty('got')
})
