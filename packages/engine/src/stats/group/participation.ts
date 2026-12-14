import { compareTuple } from '../../compat/compare.ts'
import {
  pyStrValue,
  yamlToJson,
  type YamlMapping,
  isMapping,
  isSequence,
  pyTruthy,
} from '../../data/yaml.ts'
import { sessionAttendees, sessionVersions } from '../../sessions/file.ts'
import { latestRanking, storedVotes } from '../../sessions/votes.ts'
import { mappingsOf, screenOf } from './films.ts'
import { Effect } from 'effect'
import { billboardSource } from '../../sessions/facts.ts'
import { text } from '../../sqlite/row.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'
import { pyRound } from '../../compat/number.ts'
import { readRatingScale } from '../../people/rating-scale.ts'
import { Environment } from '../../runtime/Environment.ts'
import { Run } from '../../runtime/Run.ts'
import { betCounts } from '../../sessions/bet-record.ts'
import { satisfactionHistory } from '../../recommendation/group-satisfaction.ts'

// Counts, the most first.

export interface StatsCount {
  readonly name: string
  readonly count: number
}

/** How many times each name came, the most first, then by name. */
export const tally = (names: ReadonlyArray<string>): StatsCount[] => {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .toSorted((a, b) => compareTuple([-a.count, a.name], [-b.count, b.name]))
}

// Puxou a escolha [picked by] (map #586): the Presente whose Ordem put the
// Filme escolhido first, among the films of the version it came from; when
// no Ordem did, the Presente with the highest utility for it in that
// version. Ties count for each. A film from outside every version, or a
// version from before the utilities were kept, has nobody.

const byOrdem = (
  front: YamlMapping,
  screen: ReadonlyArray<string>,
  chosen: string,
): string[] =>
  sessionAttendees(front).filter(
    (person) =>
      (latestRanking(front, person) ?? []).find((film) =>
        screen.includes(film),
      ) === chosen,
  )

const byUtility = (version: YamlMapping, chosen: string): string[] => {
  const item = mappingsOf(version.get('recommendation')).find(
    (film) => pyStrValue(film.get('id') ?? null) === chosen,
  )
  const utility = yamlToJson(item?.get('utility') ?? null)
  if (utility === null || typeof utility !== 'object') return []
  const known = Object.entries(utility).filter(
    (entry): entry is [string, number] => typeof entry[1] === 'number',
  )
  const top = Math.max(...known.map(([, value]) => value))
  return known.filter(([, value]) => value === top).map(([person]) => person)
}

/** Who Puxou a escolha of `chosen` in the Session. */
export const pickedBy = (front: YamlMapping, chosen: string): string[] => {
  const from = sessionVersions(front).findLast((version) =>
    screenOf(version).includes(chosen),
  )
  if (from === undefined) return []
  const ordem = byOrdem(front, screenOf(from), chosen)
  return ordem.length > 0 ? ordem : byUtility(from, chosen)
}

// The films Trocado in a Session, and by whom: each Presente who said no
// to it in the swipe, or else the Session's Dono, whose Trocar on the
// Cartaz names nobody else. A film counts once per Session. A Já vi is no
// Trocado (#969): the film the Cartaz recorded a Já visto of (its Já vi,
// with the `trocar: já vi` it marks by itself, #326, or a Vi e gostei of
// the swipe; Fonte `cartaz <id>`), or that a version dropped as `seen`,
// counts only when some Presente also said no to it.

export interface SessionSwap {
  readonly film: string
  readonly by: ReadonlyArray<string>
}

const sequence = (version: YamlMapping, key: string) => {
  const value = version.get(key)
  return isSequence(value) ? value : []
}

const swappedIds = (versions: ReadonlyArray<YamlMapping>): Set<string> =>
  new Set(
    versions.flatMap((version) => sequence(version, 'swapped').map(pyStrValue)),
  )

/** The films some version dropped as a Já vi. */
const seenIds = (versions: ReadonlyArray<YamlMapping>): Set<string> =>
  new Set(
    versions.flatMap((version) =>
      sequence(version, 'dropped')
        .filter(isMapping)
        .filter((drop) => pyStrValue(drop.get('cause') ?? null) === 'seen')
        .map((drop) => pyStrValue(drop.get('id') ?? null)),
    ),
  )

/** Session id → the films its Cartaz recorded a Já visto of. */
export const cartazSeen = (sessions: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const bySource = new Map(sessions.map((id) => [billboardSource(id), id]))
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT DISTINCT fonte, filme_id FROM ja_vistos
          WHERE fonte IN (SELECT value FROM json_each(?))`,
        JSON.stringify([...bySource.keys()]),
      ),
    )
    const seen = new Map<string, Set<string>>()
    for (const row of rows) {
      const id = bySource.get(text(row, 'fonte'))
      if (id === undefined) continue
      const films = seen.get(id) ?? new Set<string>()
      films.add(text(row, 'filme_id'))
      seen.set(id, films)
    }
    return seen
  })

/** The Session's Trocados, each with who swapped it; `seenOnCartaz`, the
 * films its Cartaz recorded a Já visto of. */
export const sessionSwaps = (
  front: YamlMapping,
  seenOnCartaz: ReadonlySet<string> = new Set(),
): SessionSwap[] => {
  const versions = sessionVersions(front)
  const noes = versions
    .flatMap(storedVotes)
    .filter((vote) => vote.vote === 'no')
  const seen = new Set([...seenIds(versions), ...seenOnCartaz])
  const owner = front.get('owner')
  const dono = pyTruthy(owner) ? [pyStrValue(owner ?? null)] : []
  return [...swappedIds(versions)].flatMap((film) => {
    const voters = [
      ...new Set(noes.filter((v) => v.film === film).map((v) => v.person)),
    ]
    if (voters.length > 0) return [{ film, by: voters }]
    return seen.has(film) ? [] : [{ film, by: dono }]
  })
}

// The Aposta hit rate of each Pessoa of the group (#613): her acertos and
// fracassos in the group's Sessions, read as the Histórico de apostas reads
// them (`sessions/bet-record.ts`), counted once each, without the
// Decaimento.

export interface BetHitRate {
  readonly person: string
  readonly successes: number
  readonly failures: number
  /** Acertos over acertos and fracassos, to 4 places; null with neither. */
  readonly rate: number | null
}

/** Each Pessoa's hit rate, in the order asked. */
export const betHitRates = (
  people: ReadonlyArray<string>,
  sessions: ReadonlyArray<{ readonly id: string; readonly front: YamlMapping }>,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const { today } = yield* Run
    const counts = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const scales = new Map(
          yield* Effect.forEach(people, (person) =>
            Effect.map(
              readRatingScale(db, person, weights),
              (scale) => [person, scale] as const,
            ),
          ),
        )
        return yield* betCounts(
          { db, today, attendees: people, scales },
          sessions,
        )
      }),
    )
    return people.map((person): BetHitRate => {
      const { successes, failures } = counts.get(person) ?? {
        successes: 0,
        failures: 0,
      }
      const total = successes + failures
      return {
        person,
        successes,
        failures,
        rate: total === 0 ? null : pyRound(successes / total, 4),
      }
    })
  })

// The Satisfação of each Pessoa of the group over time (#613): right after
// each of the group's Sessions with Feedback and a chosen film, what the
// default Regra would have weighed for this group then, the same
// computation as the Recomendação's (`recommendation/group-satisfaction.ts`).
// A Casa's series (#626) reads only the Casa's Sessions, its window of #492.

export interface SatisfactionPoint {
  readonly session: string
  readonly date: string
  /** In the order asked; null with no reaction in her window. Rounded to 4
   * places, as `satisfactionNow`. */
  readonly people: ReadonlyArray<{
    readonly person: string
    readonly satisfaction: number | null
  }>
  /** Rounded to 4 places; null with fewer than two satisfactions. */
  readonly disagreement: number | null
}

const rounded = (value: number | null): number | null =>
  value === null ? null : pyRound(value, 4)

/** The series, the oldest first; none for a single Pessoa, who is behind
 * nobody. With a Casa's slug, its window is the Casa's Sessions (#492). */
export const satisfactionOverTime = (
  people: ReadonlyArray<string>,
  sessions: ReadonlySet<string>,
  household: string | null = null,
) =>
  Effect.gen(function* () {
    if (people.length < 2) return []
    const { weights } = yield* Environment
    const after = yield* (yield* Sqlite).read((db) =>
      satisfactionHistory(
        db,
        people,
        weights.satisfaction.window,
        sessions,
        household,
      ),
    )
    return after.map(({ session, group }): SatisfactionPoint => ({
      session: text(session, 'id'),
      date: text(session, 'data'),
      people: people.map((person) => ({
        person,
        satisfaction: rounded(group.people.get(person)?.satisfaction ?? null),
      })),
      disagreement: rounded(group.disagreement),
    }))
  })
