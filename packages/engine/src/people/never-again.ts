// Nunca mais (#400): a film Veto in one tap. Each Pessoa says it for
// herself, the Dono on the Cartaz (`nunca mais` in its text) and each
// Presente on the Link da Sessão (`never` in her Votos). The film leaves
// the Session as a Trocado of hers, and the Veto goes into her file at
// once, inside the same write: she speaks for herself, so no Dono's yes is
// waited for. One Veto per target: a film she had vetoed keeps the first.

import { Effect } from 'effect'
import type { EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import type { Connection, SqliteError } from '../sqlite/Sqlite.ts'
import { required, savePersonAndSync } from './actions.ts'
import { targetLabel } from './facts.ts'
import { resolvePerson } from './people.ts'
import { addItem, type Person } from './Person.ts'
import type { DataStore } from '../data/DataStore.ts'

/** The Veto's text, as she said it. */
const NEVER_AGAIN = 'nunca mais'

/** A film someone said Nunca mais to. */
export interface NeverAgainAsked {
  /** Her slug. */
  readonly person: string
  readonly film: string
}

/** A Veto a Nunca mais recorded, or found already recorded. */
export interface NeverAgainVeto {
  readonly person: string
  readonly film: string
  readonly title: string
  /** False when she had vetoed the film before. */
  readonly new: boolean
}

/** Records each film Veto on its Pessoa, inside a write already open, and
 * saves each Pessoa whose file changed once. A film outside the Catálogo
 * writes nothing. */
export const recordNeverAgain = (
  db: Connection | null,
  asked: ReadonlyArray<NeverAgainAsked>,
  today: string,
): Effect.Effect<
  NeverAgainVeto[],
  EngineError | SqliteError,
  Environment | DataStore
> =>
  Effect.gen(function* () {
    if (asked.length === 0) return []
    const connection = yield* required(db)
    const labelled = []
    for (const item of asked)
      labelled.push({
        ...item,
        title: yield* targetLabel(connection, item.film),
      })
    const people = new Map<string, Person>()
    const changed = new Set<string>()
    const vetoes: NeverAgainVeto[] = []
    for (const { person: slug, film, title } of labelled) {
      const person = people.get(slug) ?? (yield* resolvePerson(slug))
      const { person: updated, added } = yield* addItem(person, 'vetoes', {
        text: NEVER_AGAIN,
        target: film,
        label: title,
        date: today,
      })
      people.set(slug, updated)
      if (added) changed.add(slug)
      vetoes.push({ person: slug, film, title, new: added })
    }
    for (const [slug, person] of people)
      if (changed.has(slug)) yield* savePersonAndSync(db, person)
    return vetoes
  })
