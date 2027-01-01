import { existsSync, readFileSync } from 'node:fs'
import type { Network } from './browser'
import { firstTouchPair, type TouchArm } from '../flow-timing'

export const ROUNDS = { slow: 8, fast: 4 }
const FLOWS = [
  'settings',
  'player',
  'profile',
  'votes',
  'search',
  'lists',
] as const
export type PlayArm = `play-${'auto' | 'manipulation'}-${1 | 2}`
export type VoteArm = 'vote-auto' | 'vote-manipulation'
const order = 'ABBABAAB'

export type Flow =
  | VoteArm
  | (typeof FLOWS)[number]
  | TouchArm
  | PlayArm
  | 'play-first'

/** Each policy leads twice at each parity. Each press gets a fresh page. */
function playTurn(turn: number): PlayArm[] {
  const auto: PlayArm[] = ['play-auto-1', 'play-auto-2']
  const changed: PlayArm[] = ['play-manipulation-1', 'play-manipulation-2']
  const arms = order[turn] === 'A' ? [auto, changed] : [changed, auto]
  return arms.flatMap((pair) => (turn % 2 ? pair.reverse() : pair))
}

export interface Turn {
  readonly flow: Flow
  readonly network: Network
  readonly turn: number
}
export const nameOf = ({ flow, network, turn }: Turn) =>
  `${flow}-${network}-${turn}`

/** What was done in this file already. */
const doneIn = (file: string, first?: { build: string; action: string }) =>
  new Set(
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(
            (line) =>
              JSON.parse(line) as {
                name: string
                launch?: string
                build?: string
                action?: string
              },
          )
          .filter(({ name }) => name === 'done')
          .map((row) => {
            if (
              first &&
              (!row.launch?.startsWith('play-first-') ||
                row.build !== first.build ||
                row.action !== first.action)
            )
              throw new Error(
                'Use a separate Play log for each build and policy',
              )
            return row.launch as string
          })
      : [],
  )

export function voteTurns() {
  const turns: Turn[][] = Array.from(order, (lead, turn) => {
    const arms: VoteArm[] = ['vote-auto', 'vote-manipulation']
    if (lead === 'B') arms.reverse()
    return arms.map<Turn>((flow) => ({ flow, turn, network: 'slow' }))
  })
  return turns
}

// A begin consumes the arm even if the process disappears before the first
// result. A truncated record or a mixed log must stop the run.
function votePlan(file: string, build: string) {
  const turns = voteTurns()
  const sequence = turns.flat().map(nameOf)
  let used = 0
  let active: string | undefined
  const log = existsSync(file) ? readFileSync(file, 'utf8') : ''
  if (log && !log.endsWith('\n')) throw new Error('Incomplete vote log')
  for (const line of log.split('\n').filter(Boolean)) {
    const row = JSON.parse(line) as {
      name: string
      launch?: string
      build?: string
    }
    if (!['begin', 'done', 'failed'].includes(row.name)) continue
    if (
      !row.launch ||
      row.build !== build ||
      row.launch !== (row.name === 'begin' ? sequence[used] : active)
    )
      throw new Error('Use a separate ordered vote log per build')
    if (row.name === 'begin') {
      active = row.launch
      used++
    } else active = undefined
  }
  const next = turns.flat()[used]
  return {
    identity: { build },
    remaining: turns.length - Math.floor(used / 2),
    now: next ? [[next]] : [],
    attempts: 1,
  }
}

export function plan(
  file: string,
  values: {
    only?: string | undefined
    rounds: string
    fast?: boolean
    next?: boolean
    'expect-action'?: string | undefined
  },
  build?: string,
) {
  if (existsSync(file + '.pairs'))
    throw new Error('Use only vote-pairs with this log')
  const policy = values.only === 'touch-policy'
  const play = values.only === 'play-touch'
  const first = values.only === 'play-first'
  const expected = values['expect-action']
  if (
    first &&
    (!values.next || (expected !== 'auto' && expected !== 'manipulation'))
  )
    throw new Error(
      '--only play-first requires --next and --expect-action auto or manipulation',
    )
  if (!first && expected !== undefined)
    throw new Error('--expect-action requires --only play-first')
  if (values.only === 'vote-touch') {
    if (!values.next || values.fast || !build)
      throw new Error('vote-touch requires PHONE_BUILD and --next on slow only')
    return votePlan(file, build)
  }
  const paired = first || play || policy || values.only === 'first-touch'
  if (values.next && !paired)
    throw new Error(
      '--next requires --only first-touch or --only touch-policy or --only play-touch or --only play-first',
    )
  if (first && !build) throw new Error('Set PHONE_BUILD for play-first')
  const identity =
    first && build && expected ? { build, action: expected } : undefined
  const done = doneIn(file, identity)
  const rounds: Turn[][] = []
  for (const network of ['slow', 'fast'] as const) {
    if (network === 'fast' && !values.fast) continue
    for (let turn = 0; turn < ROUNDS[network]; turn++) {
      // The diagnostic replaces the rotation only when selected alone.
      const flows: Flow[] = first
        ? ['play-first']
        : play
          ? playTurn(turn)
          : paired
            ? firstTouchPair(turn, policy)
            : FLOWS.map((_, i) => FLOWS[(i + turn) % FLOWS.length]!).filter(
                (flow) => !values.only || values.only.split(',').includes(flow),
              )
      rounds.push(
        flows
          .map((flow) => ({ flow, network, turn }))
          .filter((one) => !done.has(nameOf(one))),
      )
    }
  }
  const pending = rounds.filter((round) => round.length)
  const selected = pending.slice(0, Number(values.rounds))
  return {
    identity,
    remaining: pending.length,
    now: values.next
      ? selected.slice(0, 1).map((round) => round.slice(0, 1))
      : selected,
    attempts: values.next ? 1 : 2,
  }
}
