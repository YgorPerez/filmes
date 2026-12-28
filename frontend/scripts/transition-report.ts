// The tables of the tabs' and menus' timings (#4431), from the JSON lines
// that `e2e/page-transitions.e2e.ts` writes, from `frontend/`:
//
//   node scripts/transition-report.ts page-transitions.jsonl
//
// The times come from the runs without a trace, and the frames from the
// traced ones: those between a command and what it asked for in place.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { readFileSync } from 'node:fs'
import { commandTimes, frameWork } from './command-timing.ts'

interface Launch {
  readonly project: string
  readonly build: string
  readonly traced: boolean
  readonly still: boolean
  readonly by: string
}
interface Command extends Launch {
  readonly name: string
  readonly first: boolean
  readonly at?: number
  readonly clicked?: number
  readonly answered?: number | null
  readonly ready?: number | null
  readonly strayed?: boolean
  readonly agree?: boolean
  readonly gap: number
}
interface Trace extends Launch {
  readonly name: 'trace'
  readonly frames: readonly { at: number; work: number }[]
}
type Line = Command | Trace

const file = process.argv[2]
if (!file) throw new Error('Say which file the timings are in')
const lines = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Line)
const isTrace = (line: Line): line is Trace => line.name === 'trace'
const isCommand = (line: Line): line is Command => !isTrace(line)

const ms = (value: number | null) =>
  value === null || Number.isNaN(value)
    ? '—'
    : value.toFixed(value < 20 ? 2 : 0)

/** `of` by profile, input, `name` and build, one table row each. */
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
    [
      line.project,
      line.by,
      name(line) + (line.still ? ', reduced motion' : ''),
      line.build,
    ].join(' | '),
  )
  for (const [key, group] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1)))
    console.log(`| ${key} | ${cells(group).join(' | ')} |`)
}

const nameOf = ({ name, first }: Command) => (first ? `${name}, first` : name)
const plain = lines.filter(isCommand).filter(({ traced }) => !traced)

/** Back is a call to the history: it has no input to count from. */
table(
  'From the press to its acknowledgement in sight',
  ['n', 'within 100', 'none', 'p50', 'p95', 'max', 'met', 'longest frame'],
  plain,
  nameOf,
  (group) => {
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
  },
)
table(
  'From the press to what it asked for, in place',
  ['p50', 'p95', 'max', 'agree', 'mark taken back'],
  plain,
  nameOf,
  (group) => {
    const times = commandTimes(group.map(({ ready }) => ready ?? null))
    return [
      ms(times.p50),
      ms(times.p95),
      ms(times.max),
      `${group.filter(({ agree }) => agree).length}/${group.length}`,
      group.filter(({ strayed }) => strayed).length,
    ]
  },
)

/** The frames of each traced launch, by the command they belong to. */
const working: (Launch & { kind: string; work: number })[] = []
let before: Command[] = []
for (const line of lines) {
  if (isCommand(line)) before.push(line)
  else {
    for (const { at, work } of line.frames) {
      const of = before.find(
        (one) => one.at && one.ready && at > one.at && at <= one.at + one.ready,
      )
      if (of)
        working.push({
          ...line,
          kind: of.name.includes('menu') ? 'a menu moves' : 'a page changes',
          work,
        })
    }
    before = []
  }
}
table(
  'The main thread’s work of each frame',
  ['frames', 'mean', 'mean met', 'tail', 'worst 1%', 'worst 1% met'],
  working,
  ({ kind }) => kind,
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
