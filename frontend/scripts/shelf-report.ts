// The tables of the shelves' timings (#4428), from the JSON lines that
// `e2e/shelf-navigation.e2e.ts` writes, from `frontend/`:
//
//   node scripts/shelf-report.ts shelf-navigation.jsonl
//
// The times come from the runs without a trace, and the frames from the
// traced ones: those between a command and its row at rest.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { readFileSync } from 'node:fs'
import { commandTimes, frameWork } from './command-timing.ts'

interface Launch {
  readonly project: string
  readonly build: string
  readonly traced: boolean
  readonly by: string
}
interface Command extends Launch {
  readonly name: string
  readonly first: boolean
  readonly at: number
  /** When the finger left, from the press. */
  readonly lifted?: number
  readonly answered: number | null
  readonly landed: number | null
  readonly ready: number | null
  readonly blank: number
  readonly wrong: number
  readonly gap: number
}
interface Return extends Launch {
  readonly name: 'return'
  readonly kept: number
  readonly came: number
  /** From the row's first frame to its place. */
  readonly after?: number
}
interface Trace extends Launch {
  readonly name: 'trace'
  readonly frames: readonly { at: number; work: number }[]
}
type Line = Command | Return | Trace

const file = process.argv[2]
if (!file) throw new Error('Say which file the timings are in')
const lines = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Line)
const isReturn = (line: Line): line is Return => line.name === 'return'
const isTrace = (line: Line): line is Trace => line.name === 'trace'
const isCommand = (line: Line): line is Command =>
  !isReturn(line) && !isTrace(line)

const ms = (value: number | null) =>
  value === null || Number.isNaN(value)
    ? '—'
    : value.toFixed(value < 20 ? 2 : 0)

/** `of` by project, input, `name` and build, one table row each. */
function table<L extends Launch>(
  title: string,
  head: readonly string[],
  of: readonly L[],
  name: (line: L) => string,
  cells: (group: readonly L[]) => readonly (string | number)[],
) {
  const columns = ['profile', 'input', 'command', 'build', ...head]
  console.log(`\n${title}\n\n| ${columns.join(' | ')} |`)
  console.log(`|${' --- |'.repeat(columns.length)}`)
  const groups = Map.groupBy(of, (line) =>
    [line.project, line.by, name(line), line.build].join(' | '),
  )
  for (const [key, group] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1)))
    console.log(`| ${key} | ${cells(group).join(' | ')} |`)
}

const commands = lines.filter(isCommand)
const plain = commands.filter(({ traced }) => !traced)
const nameOf = ({ name, first }: Command) => (first ? `${name}, first` : name)

table(
  'From the press to the answer in sight',
  ['n', 'within 100', 'none', 'p50', 'p95', 'max', 'met', 'longest frame'],
  // A burst has the row moving already: it counts by where it stops.
  plain.filter(({ name }) => name !== 'burst'),
  nameOf,
  (group) => {
    const times = commandTimes(group.map(({ answered }) => answered ?? null))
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
  },
)
table(
  'To the row at rest where it was asked, and to its pictures',
  [
    'landed p50',
    'landed p95',
    'from the lift p50',
    'ready p50',
    'ready p95',
    'blank',
    'wrong',
  ],
  plain.filter(({ name }) => ['next', 'back', 'burst'].includes(name)),
  nameOf,
  (group) => {
    const landed = commandTimes(group.map((one) => one.landed ?? null))
    const lift = commandTimes(
      group.map(({ landed, lifted }) =>
        landed && lifted ? landed - lifted : null,
      ),
    )
    const ready = commandTimes(group.map((one) => one.ready ?? null))
    return [
      ms(landed.p50),
      ms(landed.p95),
      ms(lift.p50),
      ms(ready.p50),
      ms(ready.p95),
      `${group.filter(({ blank }) => blank).length}/${group.length}`,
      group.filter(({ wrong }) => wrong).length,
    ]
  },
)
table(
  'Back from a title: the row where she left it',
  ['kept', 'at its place p50', 'max'],
  lines.filter(isReturn),
  () => 'return',
  (group) => {
    const kept = group.filter(({ kept, came }) => Math.abs(kept - came) <= 1)
    const times = commandTimes(kept.map(({ after }) => after ?? null))
    return [`${kept.length}/${group.length}`, ms(times.p50), ms(times.max)]
  },
)

/** The frames of each traced launch, with its commands before it. */
const moving: (Launch & { work: number })[] = []
let before: Command[] = []
for (const line of lines) {
  if (isCommand(line)) before.push(line)
  if (!isTrace(line)) continue
  for (const { at, work } of line.frames)
    if (
      before.some(
        (one) =>
          one.name !== 'open' &&
          one.landed !== null &&
          at > one.at &&
          at <= one.at + one.landed,
      )
    )
      moving.push({ ...line, work })
  before = []
}
table(
  'The main thread’s work of each frame while something moves',
  ['frames', 'mean', 'mean met', 'tail', 'worst 1%', 'worst 1% met'],
  moving,
  () => 'motion',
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
