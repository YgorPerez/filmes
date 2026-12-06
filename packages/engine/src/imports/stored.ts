// The original files of the imports, kept in filmes-dados (`importar/
// arquivos.py`): `imports/<slug>/<kind>-<sha256>.<ext>`, recorded in the
// Pessoa's `imports:` with the day, the original name and the hash.

import { createHash } from 'node:crypto'
import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import { checkImportsQuota } from '../data/limits.ts'
import { isMapping, pyStrValue, type YamlMapping } from '../data/yaml.ts'
import { savePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Environment } from '../runtime/Environment.ts'
import { Run } from '../runtime/Run.ts'

/** The kind of the snapshots of her Trakt profile read by the API (#269):
 * each holds her whole history, so only the latest one counts. A new
 * Session reads it, so it is no import of the day's quota (#527). */
export const TRAKT_API_KIND = 'trakt-api'

/** The Pessoa's import records of a kind. */
const recordsOf = (person: Person, kind: string): YamlMapping[] =>
  person.imports.filter(
    (record): record is YamlMapping =>
      isMapping(record) && record.get('kind') === kind,
  )

/** Reads each stored file of the Pessoa's imports of a kind, in the order
 * recorded (`arquivos.registrados`); a recorded file missing from
 * filmes-dados is `invalid_data`. */
export const storedImports = <A>(
  person: Person,
  kind: string,
  read: (path: string, content: Buffer) => Effect.Effect<A, EngineError>,
): Effect.Effect<A[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const results: A[] = []
    for (const record of recordsOf(person, kind)) {
      const file = pyStrValue(record.get('file') ?? null)
      const content = yield* store.readBytes(file)
      if (content === null)
        return yield* engineError(
          'invalid_data',
          `people/${person.slug}.md registra o import ${file}, que não está no repo de dados`,
        )
      results.push(
        yield* read(
          yield* store.locate(file),
          Buffer.from(content.buffer, content.byteOffset, content.byteLength),
        ),
      )
    }
    return results
  })

export interface Stored {
  /** The Pessoa with the new record, or as she was. */
  readonly person: Person
  /** Relative to filmes-dados. */
  readonly file: string
  readonly new: boolean
}

/** Keeps the original file and records it in the Pessoa's file
 * (`arquivos.guardar`); the same content of the same kind is kept once. */
export const storeImport = (
  person: Person,
  kind: string,
  original: string,
  content: Uint8Array,
  extension: string,
): Effect.Effect<Stored, EngineError, DataStore | Environment | Run> =>
  Effect.gen(function* () {
    const sha = createHash('sha256').update(content).digest('hex')
    const same = recordsOf(person, kind).find(
      (record) => record.get('sha256') === sha,
    )
    if (same !== undefined)
      return { person, file: pyStrValue(same.get('file') ?? null), new: false }
    const { today } = yield* Run
    if (kind !== TRAKT_API_KIND) yield* checkImportsQuota(today, TRAKT_API_KIND)
    const file = `imports/${person.slug}/${kind}-${sha}.${extension}`
    yield* (yield* DataStore).write(file, content)
    const record: YamlMapping = new Map<string, string>([
      ['kind', kind],
      ['file', file],
      ['date', today],
      ['original', original],
      ['sha256', sha],
    ])
    const updated: Person = { ...person, imports: [...person.imports, record] }
    yield* savePerson(updated)
    return { person: updated, file, new: true }
  })
