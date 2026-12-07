// The films Trocado in a Session, and by whom: each Presente who said no
// to it in the swipe, or else the Session's Dono, whose Trocar on the
// Cartaz names nobody else. A film counts once per Session. A Já vi is no
// Trocado (#969): the film the Cartaz recorded a Já visto of (its Já vi,
// with the `trocar: já vi` it marks by itself, #326, or a Vi e gostei of
// the swipe; Fonte `cartaz <id>`), or that a version dropped as `seen`,
// counts only when some Presente also said no to it.

import { Effect } from 'effect'
import {
  isMapping,
  isSequence,
  pyStrValue,
  pyTruthy,
  type YamlMapping,
} from '../../data/yaml.ts'
import { sessionVersions } from '../../sessions/file.ts'
import { billboardSource } from '../../sessions/facts.ts'
import { storedVotes } from '../../sessions/votes.ts'
import { text } from '../../sqlite/row.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'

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
