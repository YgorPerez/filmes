// The tables of the titles' timings (#4437), from the JSON lines that
// `e2e/title-pages.e2e.ts` writes, from `frontend/`:
//
//   node scripts/title-report.ts title-pages.jsonl
//
// The times come from the runs without a trace, and the frames from the
// traced ones: those between a command and what it asked for in place.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { readFileSync } from 'node:fs'
import type { titleArrival } from '../e2e/title-probe.ts'
import { commandTimes, frameWork } from './command-timing.ts'
import { ms, table } from './timing-table.ts'

interface Command {
  readonly project: string
  readonly build: string
  readonly round?: string
  readonly traced: boolean
  readonly by: string
  readonly name: string
  readonly first: boolean
  readonly load: number
  readonly gap: number
  /** How long the tab of the Parecidos took, on a title just opened. */
  readonly similar?: number | false | null
  readonly arrival?: Awaited<ReturnType<typeof titleArrival>>
  /** When the card she pressed showed it. */
  readonly held?: number | null
  readonly answered?: number | null
  readonly ready?: number | null
  readonly art?: number | null
  readonly strayed?: boolean
  readonly stale?: number
  readonly wrong?: number
  readonly agree?: boolean
  /** The main thread's work of each frame until it was ready. */
  readonly work?: readonly number[]
}

const file = process.argv[2]
if (!file) throw new Error('Say which file the timings are in')
const lines = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Command)
const plain = lines.filter(({ traced }) => !traced)
const nameOf = ({ name }: Command) => name

const answers = (group: readonly Command[]) => {
  // One that ended wrong is a failure, whatever it showed first.
  const times = commandTimes(
    group.map(({ answered, agree }) => (agree ? (answered ?? null) : null)),
  )
  return [
    times.samples,
    times.within,
    times.failures,
    ms(times.p50),
    ms(times.p95),
    ms(times.max),
    times.met ? 'yes' : 'no',
    ms(Math.max(...group.map(({ gap }) => gap))),
  ]
}
const ANSWERS = [
  'n',
  'within 100',
  'failed',
  'p50',
  'p95',
  'max',
  'met',
  'longest frame',
]
table(
  'The first command of a launch',
  ANSWERS,
  plain.filter(({ first }) => first),
  nameOf,
  answers,
)
table(
  'From the press to its acknowledgement in sight',
  ANSWERS,
  plain,
  nameOf,
  answers,
)
table(
  'To the content in place, and to its pictures',
  [
    'ready p50',
    'ready p95',
    'pictures p50',
    'pictures p95',
    'card pressed p50',
    'card pressed p95',
    'agree',
    'taken back',
    'stale',
    'wrong picture',
    'tab of the Parecidos p50',
    'p95',
  ],
  plain,
  nameOf,
  (group) => {
    const ready = commandTimes(group.map(({ ready }) => ready ?? null))
    const art = commandTimes(group.map(({ art }) => art ?? null))
    const held = commandTimes(group.flatMap(({ held }) => (held ? [held] : [])))
    const similar = commandTimes(
      group.flatMap(({ similar }) => (similar ? [similar] : [])),
    )
    const count = (holds: (one: Command) => unknown) =>
      group.filter(holds).length
    return [
      ms(ready.p50),
      ms(ready.p95),
      ms(art.p50),
      ms(art.p95),
      ms(held.p50),
      ms(held.p95),
      `${count(({ agree }) => agree)}/${group.length}`,
      count(({ strayed }) => strayed),
      count(({ stale }) => stale),
      count(({ wrong }) => wrong),
      ms(similar.p50),
      ms(similar.p95),
    ]
  },
)
table(
  'From the press to the new document (cumulative ms), p50 (n) per metric',
  [
    'navigation',
    'first byte',
    'last byte',
    'first contentful paint',
    'ready',
    'HTML bytes (encoded)',
  ],
  plain.flatMap((line) => (line.arrival ? [{ ...line, ...line.arrival }] : [])),
  (line) => line.name,
  (group) =>
    (
      [
        'navigation',
        'firstByte',
        'lastByte',
        'paint',
        'ready',
        'bytes',
      ] as const
    ).map((key) => {
      const { p50, samples } = commandTimes(
        group.flatMap((line) => line[key] ?? []),
      )
      return `${ms(p50)} (${samples})`
    }),
)
table(
  'The machine: its load as each command ended',
  ['commands', 'least', 'p50', 'most'],
  lines,
  ({ round, traced }) => `round ${round ?? '—'}${traced ? ', traced' : ''}`,
  (group) => {
    const { p50 } = commandTimes(group.map(({ load }) => load))
    const loads = group.map(({ load }) => load)
    return [
      group.length,
      ms(Math.min(...loads)),
      ms(p50),
      ms(Math.max(...loads)),
    ]
  },
)
/** The kinds of change the page draws. */
const kindOf = ({ name }: Command) => {
  if (name.startsWith('open')) return 'a title opens'
  return name === 'back' ? 'back to Início' : 'a part opens'
}
table(
  'The main thread’s work of each frame',
  ['frames', 'mean', 'mean met', 'tail', 'worst 1%', 'worst 1% met'],
  lines.flatMap((line) =>
    (line.work ?? []).map((work) => ({ ...line, spent: work })),
  ),
  kindOf,
  (group) => {
    const work = frameWork(group.map(({ spent }) => spent))
    return [
      work.frames,
      ms(work.mean),
      work.meanMet ? 'yes' : 'no',
      work.tail,
      ms(work.low),
      work.lowMet ? 'yes' : 'no',
    ]
  },
)
