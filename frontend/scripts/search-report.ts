// The tables of the search's timings (#4434), from the JSON lines that
// `e2e/search-results.e2e.ts` writes, from `frontend/`:
//
//   node scripts/search-report.ts search-results.jsonl
//
// The times come from the runs without a trace, and the frames from the
// traced ones.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { readFileSync } from 'node:fs'
import { commandTimes, frameWork } from './command-timing.ts'
import { ms, table, type Launch } from './timing-table.ts'

interface Command extends Launch {
  readonly name: string
  readonly first: boolean
  readonly at?: number
  readonly response?: number | null
  readonly acknowledged?: number | null
  readonly answered?: number | null
  readonly landed?: number | null
  readonly ready?: number | null
  readonly blank?: number
  readonly wrong?: number
  readonly gap: number
  readonly load: number
  /** When the read it waited for was sent and answered; null with none. */
  readonly read?: { sent: number; came: number } | null
  /** While the sheet slid, on the clock of the frames. */
  readonly slid?: readonly [number, number]
}
interface Trace extends Launch {
  readonly name: 'trace'
  readonly frames: readonly { at: number; work: number }[]
}
type Line = Command | Trace | (Launch & { readonly name: 'launch' })

const file = process.argv[2]
if (!file) throw new Error('Say which file the timings are in')
const lines = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Line)
const isTrace = (line: Line): line is Trace => line.name === 'trace'
const isCommand = (line: Line): line is Command =>
  !isTrace(line) && line.name !== 'launch'
const commands = lines.filter(isCommand)
const plain = commands.filter(({ traced }) => !traced)
/** What the list shows is not the answer to a key: it waits on purpose. */
const isSearch = ({ name }: Command) => name.startsWith('search')
const nameOf = ({ name }: Command) => name

/** p50, p95 and the worst of `times`. */
const spread = (times: readonly (number | null | undefined)[]) => {
  const { p50, p95, max } = commandTimes(times.map((time) => time ?? null))
  return [ms(p50), ms(p95), ms(max)].join(' / ')
}

table(
  'From the press to the answer in sight',
  ['n', 'within 100', 'none', 'p50 / p95 / max', 'met', 'longest frame'],
  plain.filter((line) => !isSearch(line)),
  nameOf,
  (group) => {
    const times = commandTimes(group.map(({ response }) => response ?? null))
    return [
      times.samples,
      times.within,
      times.failures,
      spread(group.map(({ response }) => response)),
      times.met ? 'yes' : 'no',
      ms(Math.max(...group.map(({ gap }) => gap))),
    ]
  },
)
table(
  'The first command of each launch',
  ['n', 'within 100', 'p50 / p95 / max'],
  plain.filter(({ first }) => first),
  nameOf,
  (group) => [
    group.length,
    commandTimes(group.map(({ response }) => response ?? null)).within,
    spread(group.map(({ response }) => response)),
  ],
)
table(
  'From the last key to its titles, in ms (p50 / p95 / max)',
  [
    'n',
    'none',
    'skeletons or titles',
    'read sent',
    'network',
    'titles after the network',
    'titles in place',
    'pictures',
    'wrong',
    'longest frame',
  ],
  plain.filter((line) => isSearch(line) || line.name === 'enter'),
  nameOf,
  (group) => {
    const read = group.filter((one) => one.read)
    return [
      group.length,
      group.filter(({ landed }) => landed == null).length,
      spread(group.map(({ acknowledged }) => acknowledged)),
      read.length ? spread(read.map((one) => one.read!.sent)) : '—',
      read.length
        ? spread(read.map((one) => one.read!.came - one.read!.sent))
        : '—',
      read.length
        ? spread(
            read.map((one) =>
              one.answered == null ? null : one.answered - one.read!.came,
            ),
          )
        : '—',
      spread(group.map(({ landed }) => landed)),
      spread(group.map(({ ready }) => ready)),
      group.filter(({ wrong }) => wrong).length,
      ms(Math.max(...group.map(({ gap }) => gap))),
    ]
  },
)
table(
  'The sheet of a title: in sight, with its name, or gone (p50 / p95 / max)',
  ['n', 'in sight', 'with its name, or gone'],
  plain.filter(({ name }) => name.startsWith('open') || name === 'close'),
  nameOf,
  (group) => [
    group.length,
    spread(group.map(({ acknowledged }) => acknowledged)),
    spread(group.map(({ landed }) => landed)),
  ],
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
    'the sheet slides': before.flatMap(({ slid }) => (slid ? [slid] : [])),
    'typing, to the titles': before.flatMap(({ at, landed, name }) =>
      at && landed && !/^(?:open|close)/u.test(name)
        ? [[at, at + landed] as const]
        : [],
    ),
  }
  for (const [what, during] of Object.entries(spans))
    for (const { work } of within(during)) moving.push({ ...line, what, work })
  before = []
}
table(
  'The main thread’s work of each frame',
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
const loads = plain.map(({ load }) => load).sort((a, b) => a - b)
if (loads.length)
  console.log(
    `\nLoad of the machine: ${loads[0]!.toFixed(1)} to ${loads.at(-1)!.toFixed(1)}, median ${loads[loads.length >> 1]!.toFixed(1)}`,
  )
