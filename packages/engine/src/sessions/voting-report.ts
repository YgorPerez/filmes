import type { SharedAction } from './votes.ts'
import { toYaml } from './directory.ts'
import { Clock, Effect, Schema } from 'effect'
import { yamlToJson, type YamlMapping, type YamlValue } from '../data/yaml.ts'
import { Today } from '../runtime/EngineError.ts'
import {
  isDeleted,
  readSessionFile,
  sessionAttendees,
  sessionIds,
} from './file.ts'

const key = 'voting_metrics'
const Metrics = Schema.Struct({
  start: Schema.String,
  last: Schema.String,
  startedMs: Schema.Finite,
  choiceMs: Schema.optionalKey(Schema.Finite),
  matches: Schema.Finite,
  first: Schema.Boolean,
  exhaustedAt: Schema.Finite,
  paused: Schema.Boolean,
  turn: Schema.Finite,
  retries: Schema.Finite,
  automatic: Schema.Finite,
})
const valid = Schema.is(Metrics)
function metrics(front: YamlMapping) {
  const raw = front.get(key)
  const value = raw && yamlToJson(raw)
  return valid(value) ? value : undefined
}

export const observeVoting = Effect.fnUntraced(function* (
  front: Map<string, YamlValue>,
  action: SharedAction | 'confirm' | undefined,
  today: string,
  turn: { remaining: number; matches: number; paused: boolean } | undefined,
) {
  if (!action) {
    front.delete(key)
    return
  }
  const previous = metrics(front)
  if (!previous && (action !== 'start' || sessionAttendees(front).length < 5))
    return
  if (!turn || previous?.choiceMs !== undefined) return
  const now = yield* Clock.currentTimeMillis
  const state = previous ?? {
    start: today,
    startedMs: now,
    matches: 0,
    first: false,
    exhaustedAt: 0,
    paused: false,
    turn: 1,
    retries: 0,
    automatic: 0,
  }
  const position =
    sessionAttendees(front).length - Math.max(1, turn.remaining) + 1
  const { matches, paused } = turn
  const repeat = !paused && (state.paused || position < state.turn)
  const retries = state.retries + Number(repeat && action === 'retry')
  const automatic = state.automatic + Number(repeat && action !== 'retry')
  front.set(
    key,
    toYaml({
      ...state,
      last: today,
      turn: position,
      paused,
      retries,
      automatic,
      exhaustedAt: state.exhaustedAt || (paused ? position : 0),
      matches,
      first: matches > 0 && retries + automatic === 0,
      ...(front.has('tonight') && {
        choiceMs: Math.max(0, now - state.startedMs),
      }),
    }),
  )
})

const age = (today: string, date: string) =>
  (Date.parse(today) - Date.parse(date)) / 86400000

export const votingReport = Effect.gen(function* () {
  const through = yield* (yield* Today).date
  const days = 30
  const counts = {
    starts: 0,
    firstPassMatches: 0,
    matches: 0,
    pending: 0,
    abandoned: 0,
    completed: 0,
    exhausted: 0,
    exhaustionByTurn: {} as Record<number, number>,
    automaticRepeats: 0,
    explicitRetries: 0,
  }
  let totalMs = 0
  for (const id of yield* sessionIds) {
    const { frontmatter } = yield* readSessionFile(id)
    const row = metrics(frontmatter)
    if (
      !row ||
      isDeleted(frontmatter) ||
      age(through, row.start) < 0 ||
      age(through, row.start) >= days
    )
      continue
    counts.starts++
    counts.firstPassMatches += Number(row.first)
    counts.matches += row.matches
    counts.automaticRepeats += row.automatic
    counts.explicitRetries += row.retries
    const turn = row.exhaustedAt
    if (turn)
      counts.exhaustionByTurn[turn] = (counts.exhaustionByTurn[turn] ?? 0) + 1
    if (row.choiceMs !== undefined) {
      counts.completed++
      totalMs += row.choiceMs
    } else if (row.paused) counts.exhausted++
    else if (age(through, row.last) >= 2) counts.abandoned++
    else counts.pending++
  }
  return {
    through,
    days,
    ...counts,
    firstPassPercent: counts.starts
      ? (100 * counts.firstPassMatches) / counts.starts
      : null,
    meanChoiceMs: counts.completed ? totalMs / counts.completed : null,
  }
})
