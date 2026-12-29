// The tables of the long list's timings (#4440), from the JSON lines that
// `e2e/long-lists.e2e.ts` writes, from `frontend/`:
//
//   node scripts/list-report.ts long-lists.jsonl
//
// The times come from the runs without a trace, and the frames from the
// traced ones.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { readFileSync } from 'node:fs'
import { commandTimes, frameWork } from './command-timing.ts'
import type { listMotion } from './list-timing.ts'
import { ms, table, type Launch } from './timing-table.ts'

interface Command extends Launch {
  readonly name: string
  readonly first: boolean
  readonly answered: number | null
  readonly landed: number | null
  readonly gap: number
  readonly load: number
  readonly cost: number
}
type Run = Launch &
  ReturnType<typeof listMotion> & {
    readonly name: string
    readonly run: true
    readonly at: number
  }
interface Selection extends Launch {
  readonly name: string
  readonly selection: true
  readonly wanted: string
  readonly kept: string | null
  /** How many titles it is from the one that should have the focus. */
  readonly off: number | null
}
interface Return extends Launch {
  readonly name: 'return'
  readonly wanted: { y: number; card: string; top?: number }
  readonly top?: number | null
  readonly kept?: number
  readonly cards?: readonly string[]
}
interface MemoryReading extends Launch {
  readonly name: 'memory'
  readonly when: string
  readonly phase?: 'regular' | 'immediate' | 'idle'
  readonly pending?: number
  readonly elapsed?: number
  readonly heap: number
  readonly nodes: number
  readonly listeners: number
}
interface MemoryTimeout extends Launch {
  readonly name: 'memory'
  readonly when: string
  readonly phase: 'timeout'
  readonly pending: number
  readonly elapsed: number
  readonly reason: string
}
type Memory = MemoryReading | MemoryTimeout
interface Trace extends Launch {
  readonly name: 'trace'
  readonly frames: readonly { at: number; work: number }[]
  readonly drawn: readonly number[]
}
type Line =
  | Command
  | Run
  | Selection
  | Return
  | Memory
  | Trace
  | (Launch & { readonly name: 'launch' })

const file = process.argv[2]
if (!file) throw new Error('Say which file the timings are in')
const lines = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Line)
const isRun = (line: Line): line is Run => 'run' in line
const isCommand = (line: Line): line is Command => 'answered' in line
const isSelection = (line: Line): line is Selection => 'selection' in line
const isReturn = (line: Line): line is Return => line.name === 'return'
const isMemory = (line: Line): line is Memory => line.name === 'memory'
const isTrace = (line: Line): line is Trace => line.name === 'trace'
const plain = lines.filter(({ traced }) => !traced)
const commands = plain.filter(isCommand)
const runs = plain.filter(isRun)
const nameOf = ({ name }: { name: string }) => name

/** p50, p95 and the worst of `times`. */
const spread = (times: readonly (number | null)[]) => {
  const { p50, p95, max } = commandTimes(times)
  return [ms(p50), ms(p95), ms(max)].join(' / ')
}
const withinPixel = (actual: number | null | undefined, expected: number) =>
  actual != null && Math.abs(actual - expected) <= 1
const most = (values: readonly number[]) => ms(Math.max(...values))

for (const [title, of] of [
  ['From the press to the answer in sight', commands],
  ['The first command of each launch', commands.filter(({ first }) => first)],
] as const)
  table(
    title,
    [
      'n',
      'within 100',
      'none',
      'p50 / p95 / max',
      'met',
      'not in place',
      'in place',
      'longest frame',
    ],
    of,
    nameOf,
    (group) => {
      const times = commandTimes(group.map(({ answered }) => answered))
      return [
        times.samples,
        times.within,
        times.failures,
        spread(group.map(({ answered }) => answered)),
        times.met ? 'yes' : 'no',
        group.filter(({ landed }) => landed === null).length,
        spread(group.map(({ landed }) => landed)),
        most(group.map(({ gap }) => gap)),
      ]
    },
  )
table(
  'The list in a long scroll',
  [
    'n',
    'px (median)',
    'frames',
    'bare',
    'misplaced',
    'jumps',
    'no picture',
    'most with none',
    'runs that met the end',
    'ms at the end (max)',
  ],
  runs,
  nameOf,
  (group) => {
    const sum = (of: (run: Run) => number) =>
      group.reduce((total, run) => total + of(run), 0)
    return [
      group.length,
      ms(commandTimes(group.map(({ distance }) => distance)).p50),
      sum(({ frames }) => frames),
      sum(({ bare }) => bare),
      sum(({ misplaced }) => misplaced),
      sum(({ jumps }) => jumps),
      sum(({ blank }) => blank),
      most(group.map(({ blankest }) => blankest)),
      group.filter(({ waited }) => waited > 0).length,
      most(group.map(({ waitedMs }) => waitedMs)),
    ]
  },
)
table(
  'Longest time without a frame (p50 / p95 / max of the runs), and stalls over 50 ms',
  ['n', 'moving', 'stalls', 'after the last command', 'stalls'],
  runs,
  nameOf,
  (group) => [
    group.length,
    ...(['moving', 'after'] as const).flatMap((part) => [
      spread(group.map((run) => run[part].longest)),
      group.reduce((total, run) => total + run[part].stalls, 0),
    ]),
  ],
)
table(
  'The title with the focus',
  ['n', 'kept', 'lost', 'how far off'],
  plain.filter(isSelection),
  nameOf,
  (group) => [
    group.length,
    group.filter(({ off }) => off === 0).length,
    group.filter(({ kept }) => kept === null).length,
    [...new Set(group.map(({ off }) => off))].join(', '),
  ],
)
table(
  'Back from the page of a title',
  ['n', 'same scroll and title', 'top measured', 'same place'],
  plain.filter(isReturn),
  nameOf,
  (group) => [
    group.length,
    group.filter(
      ({ wanted, kept, cards }) =>
        withinPixel(kept, wanted.y) && cards?.includes(wanted.card),
    ).length,
    group.filter(({ wanted }) => wanted.top !== undefined).length,
    group.filter(
      ({ wanted, kept, top }) =>
        wanted.top !== undefined &&
        withinPixel(kept, wanted.y) &&
        withinPixel(top, wanted.top),
    ).length,
  ],
)
const memory = plain.filter(isMemory)
const median = (values: readonly number[]) => commandTimes(values).p50 ?? '-'
table(
  'Memory after GC (medians)',
  ['n', 'heap, MB', 'DOM nodes', 'listeners', 'pending images', 'wait, ms'],
  memory.filter((row) => row.phase !== 'timeout'),
  ({ when, phase }) => [when, phase ?? 'legacy'].join(' '),
  (group) => {
    return [
      group.length,
      (commandTimes(group.map(({ heap }) => heap)).p50! / 1e6).toFixed(1),
      median(group.map(({ nodes }) => nodes)),
      median(group.map(({ listeners }) => listeners)),
      median(group.flatMap(({ pending }) => pending ?? [])),
      median(
        group.flatMap(({ elapsed }) =>
          elapsed === undefined ? [] : [Math.round(elapsed)],
        ),
      ),
    ]
  },
)

table(
  'Memory measurements that timed out',
  ['n', 'pending images (max)', 'wait, ms (max)'],
  memory.filter((row) => row.phase === 'timeout'),
  ({ when, reason }) => [when, reason].join(' '),
  (group) => [
    group.length,
    Math.max(...group.map(({ pending }) => pending)),
    Math.round(Math.max(...group.map(({ elapsed }) => elapsed))),
  ],
)

/** The frames of each traced launch, by the run they fell in. */
const moving: (Launch & { name: string; work: number })[] = []
const drawn: (Launch & { name: string; gap: number })[] = []
let before: Run[] = []
for (const line of lines) {
  if (isRun(line)) before.push(line)
  if (!isTrace(line)) continue
  const { frames, drawn: shown, ...launch } = line
  for (const { name, at, took } of before) {
    for (const { work } of frames.filter(
      (one) => one.at > at && one.at <= at + took,
    ))
      moving.push({ ...launch, name, work })
    const during = shown.filter((one) => one > at && one <= at + took)
    during
      .slice(1)
      .forEach((one, i) =>
        drawn.push({ ...launch, name, gap: one - during[i]! }),
      )
  }
  before = []
}
table(
  'The main thread’s work of each frame',
  ['frames', 'mean', 'mean met', 'tail', 'worst 1%', 'worst 1% met'],
  moving,
  nameOf,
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
table(
  'Between the frames Chrome drew',
  ['n', 'p50 / p95 / max', 'over 50 ms'],
  drawn,
  nameOf,
  (group) => [
    group.length,
    spread(group.map(({ gap }) => gap)),
    group.filter(({ gap }) => gap > 50).length,
  ],
)
const loads = commands.map(({ load }) => load).sort((a, b) => a - b)
if (loads.length)
  console.log(
    `\nLoad of the machine: ${loads[0]!.toFixed(1)} to ${loads.at(-1)!.toFixed(1)}, median ${loads[loads.length >> 1]!.toFixed(1)}`,
  )
