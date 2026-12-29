// The tables of the flows' timings (#4443, #4446, #4449 and #4452), from the
// JSON lines that `e2e/flow-baselines.e2e.ts` writes, from `frontend/`:
//
//   node scripts/flow-report.ts settings.jsonl
//
// The times come from the runs without a trace, and the frames from the
// traced ones.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { readFileSync } from 'node:fs'
import { commandTimes, frameWork } from './command-timing.ts'
import { isAmbiguous } from './flow-timing.ts'
import { ms, table, type Launch } from './timing-table.ts'

interface Command extends Launch {
  readonly round: string
  readonly name: string
  readonly first: boolean
  readonly at?: number
  readonly taken: number | null
  readonly unseen?: number
  readonly landed: number | null
  readonly gap?: number
  readonly strayed?: number
  readonly unheard?: boolean
  /** While something moved, on the clock of the frames. */
  readonly moved?: readonly (readonly [number, number])[]
}
interface Trace extends Launch {
  readonly name: 'trace'
  readonly frames: readonly { at: number; work: number }[]
}
interface End extends Launch {
  readonly name: 'launch'
  readonly round: string
  readonly speed: number
  readonly calm: { readonly mean: number; readonly max: number }
  readonly ready: {
    readonly paint?: number
    readonly usable: number
    readonly whole: number
  }
  readonly busy: readonly [number, number]
}
/** What a launch found out beside its commands. */
interface Note extends Launch {
  readonly name: 'save' | 'restored' | 'buffering' | 'return'
  readonly saved?: { readonly sent: number; readonly came: number } | null
  readonly ok?: boolean
  readonly still?: boolean
  readonly drafted?: number
  readonly kept?: number
}
interface MenuMotion extends Launch {
  readonly name: 'menu motion'
  readonly command: string
  readonly release: number | null
  readonly transition: number | null
  readonly first: number | null
  readonly complete: number | null
  readonly gaps: readonly number[]
}
type Line = Command | Trace | End | Note | MenuMotion

const file = process.argv[2]
if (!file) throw new Error('Say which file the timings are in')
const lines = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Line)
const isTrace = (line: Line): line is Trace => line.name === 'trace'
const isCommand = (line: Line): line is Command => 'taken' in line
const isEnd = (line: Line): line is End => line.name === 'launch'
const plain = lines.filter(({ traced }) => !traced)
/** A page's own load is no command: only when it was whole counts. */
const isLoad = ({ name }: Command) => name === 'reload'
const commands = plain.filter(isCommand)
const nameOf = ({ name }: Line) => name

/** p50, p95 and the worst of `times`. */
const spread = (times: readonly (number | null | undefined)[]) => {
  const { p50, p95, max } = commandTimes(times.map((time) => time ?? null))
  return [ms(p50), ms(p95), ms(max)].join(' / ')
}

const answers = [
  'n',
  'within 100',
  '%',
  'ambiguous',
  'none',
  'p50 / p95 / max',
  'met',
]
const answered = (group: readonly Command[]) => {
  const times = commandTimes(group.map(({ taken }) => taken))
  return [
    times.samples,
    times.within,
    Math.round((times.within / times.samples) * 100),
    group.filter(({ taken, unseen = 0 }) => isAmbiguous({ taken, unseen }))
      .length,
    times.failures,
    spread(group.map(({ taken }) => taken)),
    times.met ? 'yes' : 'no',
  ]
}
table(
  'From the press to the first sign of it, in ms',
  [...answers, 'longest frame', 'wrong'],
  commands.filter((line) => !isLoad(line)),
  nameOf,
  (group) => [
    ...answered(group),
    ms(Math.max(...group.map(({ gap = 0 }) => gap))),
    group.filter(({ strayed }) => strayed).length,
  ],
)
table(
  'All the commands of a profile and input',
  answers,
  commands.filter((line) => !isLoad(line)),
  () => 'all',
  answered,
)
table(
  'The first command of each launch',
  answers,
  commands.filter(({ first }) => first),
  nameOf,
  answered,
)
table(
  'From the press to the whole outcome, in ms',
  ['n', 'none', 'p50 / p95 / max'],
  commands,
  nameOf,
  (group) => [
    group.length,
    group.filter(({ landed }) => landed === null).length,
    spread(group.map(({ landed }) => landed)),
  ],
)
table(
  'The page opened for the launch, in ms (p50 / p95 / max)',
  ['n', 'first paint', 'usable', 'pictures in place'],
  plain.filter(isEnd),
  () => 'load',
  (group) => [
    group.length,
    spread(group.map(({ ready }) => ready.paint)),
    spread(group.map(({ ready }) => ready.usable)),
    spread(group.map(({ ready }) => ready.whole)),
  ],
)
table(
  'The machine',
  [
    'launches',
    'speed (1000 at least)',
    'busy before, %',
    'busy after, %',
    'calm frame, mean',
    'calm frame, worst',
  ],
  plain.filter(isEnd),
  ({ round }) => 'round ' + round,
  (group) => [
    group.length,
    [...new Set(group.map(({ speed }) => speed))].join(', '),
    group.map(({ busy }) => busy[0]).join(', '),
    group.map(({ busy }) => busy[1]).join(', '),
    ms(group.reduce((sum, { calm }) => sum + calm.mean, 0) / group.length),
    ms(Math.max(...group.map(({ calm }) => calm.max))),
  ],
)
const motion = plain.filter(
  (line): line is MenuMotion => line.name === 'menu motion',
)
if (motion.length) {
  // A directly mounted panel has no transition start or motion intervals.
  const median = (times: readonly (number | null)[]) =>
    ms(commandTimes(times.filter((time) => time !== null)).p50)
  table(
    'Profile menu motion, in ms (p50 from press for observed events)',
    [
      'n',
      'release',
      'transition start',
      'first sign',
      'complete',
      'intervals',
      'mean gap',
      'mean slowest 1%',
    ],
    motion,
    ({ command }) => command,
    (group) => {
      const gaps = frameWork(group.flatMap((row) => row.gaps))
      return [
        group.length,
        median(group.map((row) => row.release)),
        median(group.map((row) => row.transition)),
        median(group.map((row) => row.first)),
        median(group.map((row) => row.complete)),
        gaps.frames,
        ms(gaps.mean),
        ms(gaps.low),
      ]
    },
  )
}
const notes = plain.filter(
  (line): line is Note =>
    !isCommand(line) &&
    !isEnd(line) &&
    !isTrace(line) &&
    line.name !== 'menu motion',
)
const isAsItShould = ({ name, saved, ok, still, drafted, kept }: Note) =>
  ({
    save: saved,
    restored: ok,
    buffering: still,
    return: kept && kept === drafted,
  })[name]
table(
  'Beside the commands',
  ['n', 'save sent', 'save answered', 'as it should be'],
  notes,
  nameOf,
  (group) => {
    const saves = group.filter(({ saved }) => saved)
    return [
      group.length,
      saves.length ? spread(saves.map(({ saved }) => saved!.sent)) : '—',
      saves.length ? spread(saves.map(({ saved }) => saved!.came)) : '—',
      group.filter(isAsItShould).length,
    ]
  },
)

/** The frames of each traced launch, with its commands before it. */
const moving: (Launch & { what: string; work: number })[] = []
let before: Command[] = []
for (const line of lines) {
  if (isCommand(line)) before.push(line)
  if (!isTrace(line)) continue
  const within = (spans: readonly (readonly [number, number])[]) =>
    line.frames.filter(({ at }) =>
      spans.some(([from, to]) => at > from && at <= to),
    )
  const spans = {
    'something moves': before.flatMap(({ moved = [] }) => moved),
    'press to outcome': before.flatMap(({ at, landed }) =>
      at && landed ? [[at, at + landed] as const] : [],
    ),
  }
  for (const [what, during] of Object.entries(spans))
    for (const { work } of within(during)) moving.push({ ...line, what, work })
  before = []
}
table(
  'The main thread’s work of each frame, a proxy',
  ['frames', 'mean', 'mean met', 'tail', 'worst 1%', 'worst 1% met'],
  moving,
  ({ what }) => what,
  (group) => {
    const work = frameWork(group.map((frame) => frame.work))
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
