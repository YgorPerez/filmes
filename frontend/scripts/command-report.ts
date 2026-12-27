// The tables of the first command's timings (#4426), from the JSON lines that
// `e2e/first-command.e2e.ts` writes, from `frontend/`:
//
//   node scripts/command-report.ts first-command.jsonl
//
// A command counts up to the frame after the one it changed (`nextFrame`),
// the later of its two bounds. The frames are the ones of the intro, the only
// motion of a launch, and only of the traced runs.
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
  readonly when: string
  readonly launch: string
  readonly ask: string
  readonly ready?: { paint: number; usable: number; whole: number }
  readonly start: number
  readonly commands: readonly {
    readonly pressed: number
    readonly clicked: number | null
    readonly painted: number | null
    readonly nextFrame: number | null
    readonly seen?: number | null
    readonly heard: readonly string[]
  }[]
  readonly frames?: readonly { at: number; work: number }[]
  readonly drawn?: readonly number[]
}

const file = process.argv[2]
if (!file) throw new Error('Say which file the timings are in')
const launches = readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Launch)

const ms = (value: number | null | undefined) =>
  value === null || value === undefined || Number.isNaN(value)
    ? '—'
    : value.toFixed(value < 20 ? 2 : 0)

type Key = 'project' | 'by' | 'ask' | 'when' | 'launch' | 'build'

/** `launches` by the values of `keys`, one table row each. */
function rows(
  title: string,
  head: readonly string[],
  keys: readonly Key[],
  of: readonly Launch[],
  cells: (group: readonly Launch[]) => readonly (string | number)[] | null,
) {
  console.log(`\n${title}\n`)
  console.log(`| ${[...keys, ...head].join(' | ')} |`)
  console.log(`|${' --- |'.repeat(keys.length + head.length)}`)
  const groups = Map.groupBy(of, (launch) =>
    keys.map((key) => launch[key]).join(' | '),
  )
  for (const [name, group] of [...groups].sort(([a], [b]) =>
    a < b ? -1 : 1,
  )) {
    const row = cells(group)
    if (row) console.log(`| ${name} | ${row.join(' | ')} |`)
  }
}

const KEYS = ['project', 'by', 'ask', 'when', 'launch', 'build'] as const
const TIMES = ['n', 'within 100', 'none', 'p50', 'p95', 'max', 'met', 'twice']

/** The page may leave for the next document right after the frame: one more
 * frame at 60 Hz stands for the one it never saw. */
const shown = (command: Launch['commands'][number]) => {
  const { pressed, painted, nextFrame } = command
  if (painted === null) return null
  return (nextFrame ?? painted + 1000 / 60) - pressed
}

const answers = (commands: Launch['commands']) => {
  if (commands.length === 0) return null
  const times = commandTimes(commands.map(shown))
  return [
    times.samples,
    times.within,
    times.failures,
    ms(times.p50),
    ms(times.p95),
    ms(times.max),
    times.met ? 'yes' : 'no',
    commands.filter(
      ({ heard }) => heard.filter((type) => type === 'click').length > 1,
    ).length,
  ]
}

const plain = launches.filter(({ traced }) => !traced)
const traced = launches.filter((launch) => launch.traced)
rows('First command', TIMES, KEYS, plain, (group) =>
  answers(group.flatMap(({ commands }) => commands.slice(0, 1))),
)
rows('The commands after it', TIMES, KEYS, plain, (group) =>
  answers(group.flatMap(({ commands }) => commands.slice(1))),
)

const middle = (values: readonly number[]) => ms(commandTimes(values).p50)
const slow = (values: readonly number[]) => ms(commandTimes(values).p95)
rows(
  'Launch',
  ['n', 'paint p50', 'usable p50', 'usable p95', 'whole p50', 'whole p95'],
  ['project', 'launch', 'build'],
  plain.filter(({ ready }) => ready),
  (group) => {
    const of = (key: 'paint' | 'usable' | 'whole') =>
      group.map(({ ready }) => ready![key])
    return [
      group.length,
      middle(of('paint')),
      middle(of('usable')),
      slow(of('usable')),
      middle(of('whole')),
      slow(of('whole')),
    ]
  },
)

/** The intro of a traced launch that nobody cut short. */
const intro = (launch: Launch, at: number) =>
  at > launch.start + launch.ready!.paint &&
  at <
    Math.min(launch.start + launch.ready!.usable, launch.commands[0]!.pressed)
rows(
  'The intro',
  [
    'frames',
    'mean',
    'mean met',
    'tail',
    'worst 1%',
    'worst 1% met',
    'longest with no frame',
  ],
  ['project', 'launch', 'build'],
  traced.filter(({ ready }) => ready),
  (group) => {
    const work = frameWork(
      group.flatMap((launch) =>
        launch
          .frames!.filter(({ at }) => intro(launch, at))
          .map((frame) => frame.work),
      ),
    )
    const gaps = group.flatMap((launch) => {
      const drawn = launch.drawn!.filter((at) => intro(launch, at))
      return drawn.slice(1).map((at, i) => at - drawn[i]!)
    })
    return [
      work.frames,
      ms(work.mean),
      work.meanMet ? 'yes' : 'no',
      work.tail,
      ms(work.low),
      work.lowMet ? 'yes' : 'no',
      ms(Math.max(...gaps)),
    ]
  },
)
rows(
  'The screen against the page: when a picture showed it, less the time counted',
  ['n', 'min', 'p50', 'p95', 'max'],
  ['project', 'by', 'build'],
  // A pointer over the tab changes it before the press does.
  traced.filter(({ by, ready }) => ready && by !== 'pointer'),
  (group) => {
    const off = group.flatMap(({ commands }) =>
      commands.flatMap((command) => {
        const time = shown(command)
        return typeof command.seen === 'number' && time !== null
          ? [command.seen - time]
          : []
      }),
    )
    return [
      off.length,
      ms(Math.min(...off)),
      middle(off),
      slow(off),
      ms(Math.max(...off)),
    ]
  },
)
