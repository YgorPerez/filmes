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
export type Flow = (typeof FLOWS)[number] | TouchArm

export interface Turn {
  readonly flow: Flow
  readonly network: Network
  readonly turn: number
}
export const nameOf = ({ flow, network, turn }: Turn) =>
  `${flow}-${network}-${turn}`

/** What was done in this file already. */
const doneIn = (file: string) =>
  new Set(
    existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { name: string; launch?: string })
          .filter(({ name }) => name === 'done')
          .map(({ launch }) => launch as string)
      : [],
  )

export function plan(
  file: string,
  values: {
    only?: string | undefined
    rounds: string
    fast?: boolean
    next?: boolean
  },
) {
  const policy = values.only === 'touch-policy'
  const paired = policy || values.only === 'first-touch'
  if (values.next && !paired)
    throw new Error('--next requires --only first-touch or --only touch-policy')
  const done = doneIn(file)
  const rounds: Turn[][] = []
  for (const network of ['slow', 'fast'] as const) {
    if (network === 'fast' && !values.fast) continue
    for (let turn = 0; turn < ROUNDS[network]; turn++) {
      // The diagnostic replaces the rotation only when selected alone.
      const flows: Flow[] = paired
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
    remaining: pending.length,
    now: values.next
      ? selected.slice(0, 1).map((round) => round.slice(0, 1))
      : selected,
    attempts: values.next ? 1 : 2,
  }
}
