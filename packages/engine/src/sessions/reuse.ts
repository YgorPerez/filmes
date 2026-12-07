// Opening a Session is idempotent (#547). Before a new Session is opened,
// the open looks for one it repeats: an open Session of the same Dono,
// from today, with the same Presentes, that has no version yet (an open
// that broke before its Recomendação), or that was opened in the last ten
// minutes with the same request text and Regra (a retry; a request with no
// text is no retry: chips alone, or a caller opening on purpose). The open then returns
// that Session instead of creating another.

import { Clock, Effect } from 'effect'
import { compareTuple } from '../compat/compare.ts'
import type { DataStore } from '../data/DataStore.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
  type YamlValue,
} from '../data/yaml.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { Owner } from '../runtime/Owner.ts'
import { Run } from '../runtime/Run.ts'
import { isOpen, readSession, sessionIds } from './file.ts'

/** How long a repeated request returns the Session it repeats. */
const REUSE_WINDOW_MS = 10 * 60_000

/** The Session an open repeats; `versioned` when it already has its
 * Recomendação, which the open then returns as it is. */
export interface ReusedSession {
  readonly id: string
  readonly versioned: boolean
}

/** What an open asks: who opens it, for whom, with which words. */
export interface OpenAsk {
  readonly owner: string | null
  readonly attendees: ReadonlyArray<string>
  readonly request: string | null
  /** The Regra's name; `default` when the request names none. */
  readonly rule: string
}

const textOf = (value: YamlValue | undefined): string | null =>
  value !== undefined && pyTruthy(value) ? pyStrValue(value) : null

const requestOf = (front: YamlMapping): string | null => {
  const context = front.get('context')
  return isMapping(context) ? textOf(context.get('request')) : null
}

const ruleOf = (front: YamlMapping): string | null => {
  const rule = front.get('rule')
  return isMapping(rule) ? textOf(rule.get('name')) : null
}

const attendeesOf = (front: YamlMapping): string[] => {
  const attendees = front.get('attendees')
  return isSequence(attendees) ? attendees.map((p) => pyStrValue(p)) : []
}

const sameGroup = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) =>
  a.length === b.length && a.toSorted().join('\n') === b.toSorted().join('\n')

/** Whether the Session has a Recomendação: one with no films and no
 * earlier versions has none. */
const hasVersion = (front: YamlMapping): boolean =>
  pyTruthy(front.get('recommendation') ?? null) ||
  pyTruthy(front.get('versions') ?? null)

const openedAt = (front: YamlMapping): number => {
  const opened = front.get('opened_at')
  return typeof opened === 'string' ? Date.parse(opened) : Number.NaN
}

/** Whether `front` is a Session of today that `ask` repeats, at `now`. */
const repeats = (
  front: YamlMapping,
  ask: OpenAsk,
  today: string,
  now: number,
): boolean =>
  isOpen(front) &&
  textOf(front.get('date')) === today &&
  textOf(front.get('owner')) === ask.owner &&
  sameGroup(attendeesOf(front), ask.attendees) &&
  (!hasVersion(front) ||
    (ask.request !== null &&
      now - openedAt(front) <= REUSE_WINDOW_MS &&
      requestOf(front) === ask.request &&
      ruleOf(front) === ask.rule))

/** The Session of today, among those `keeps` takes, opened last; or
 * undefined. Reads the files only. */
const latestOfToday = (
  keeps: (front: YamlMapping, today: string) => boolean,
): Effect.Effect<
  { id: string; front: YamlMapping } | undefined,
  EngineError,
  DataStore | Run
> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const found: Array<{ id: string; front: YamlMapping }> = []
    for (const id of yield* sessionIds) {
      if (!id.startsWith(today)) continue
      // A deleted Session, or one the Conta does not see (#516), is not
      // hers to continue.
      const file = yield* readSession(id).pipe(
        Effect.catchIf(
          (error) =>
            error.code === 'deleted_session' ||
            error.code === 'unknown_session',
          () => Effect.succeed(null),
        ),
      )
      if (file !== null && keeps(file.frontmatter, today))
        found.push({ id, front: file.frontmatter })
    }
    return found
      .map((s) => ({
        ...s,
        key: [textOf(s.front.get('opened_at')) ?? '', s.id],
      }))
      .toSorted((a, b) => compareTuple(b.key, a.key))[0]
  })

/** The Session of today that this open repeats, the latest opened, or
 * undefined. Reads the files only. */
export const reusableSession = (
  ask: OpenAsk,
): Effect.Effect<ReusedSession | undefined, EngineError, DataStore | Run> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const latest = yield* latestOfToday((front, today) =>
      repeats(front, ask, today, now),
    )
    return latest === undefined
      ? undefined
      : { id: latest.id, versioned: hasVersion(latest.front) }
  })

/** An open Session of today, as a new Session offers to continue it
 * (#548). */
export interface SessionOfToday {
  readonly id: string
  /** The Presentes, by slug. */
  readonly attendees: ReadonlyArray<string>
  /** When it was opened (ISO), so the offer names it (#1037); null for a
   * Session written before `opened_at`. */
  readonly openedAt: string | null
}

/** The open Session of today the logged-in Dono is among the Presentes
 * of, opened last; null when there is none, or no one is logged in. A new
 * Session offers to continue it instead (#548). Reads the files only. */
export const openSessionOfToday: Effect.Effect<
  SessionOfToday | null,
  EngineError,
  DataStore | Run
> = Effect.gen(function* () {
  const owner = yield* Owner
  if (owner === null) return null
  const latest = yield* latestOfToday(
    (front, today) =>
      isOpen(front) &&
      textOf(front.get('date')) === today &&
      attendeesOf(front).includes(owner),
  )
  return latest === undefined
    ? null
    : {
        id: latest.id,
        attendees: attendeesOf(latest.front),
        openedAt: textOf(latest.front.get('opened_at')),
      }
})
