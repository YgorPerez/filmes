// Every document of the store at once, and a set of them written into an
// empty store, for `pnpm anon:copy` (#1005): it reads the pulled
// users.sqlite through one engine, changes the documents outside the
// engine, and writes them into a new users.sqlite through another. Both
// go through `DataStore`, as all user data does (ADR 0010).

import { Effect } from 'effect'
import { engineError } from '../runtime/EngineError.ts'
import { DataStore, ENGINE_AUTHOR } from './DataStore.ts'
import { sqliteStoreOnly } from './import.ts'

/** A document as the store keeps it: its path and its bytes. */
export interface StoredDocument {
  readonly path: string
  readonly body: Uint8Array
}

/** Every document of the store, in path order. */
export const allDocuments = Effect.gen(function* () {
  const store = yield* DataStore
  const documents: StoredDocument[] = []
  for (const path of yield* store.list('')) {
    const body = yield* store.readBytes(path)
    if (body !== null) documents.push({ path, body })
  }
  return documents
})

/** Writes the documents into the empty users.sqlite, in one transaction
 * whose `changes` row says `message`. */
export const writeDocuments = (
  documents: readonly StoredDocument[],
  message: string,
) =>
  Effect.gen(function* () {
    yield* sqliteStoreOnly('writeDocuments')
    const store = yield* DataStore
    if ((yield* store.list('')).length > 0)
      return yield* engineError(
        'invalid_usage',
        `${yield* store.locate('')} já tem documentos: a cópia só entra num users.sqlite vazio`,
      )
    yield* store.transactionFiles({ author: ENGINE_AUTHOR, message }, () =>
      Effect.forEach(
        documents,
        (document) => store.write(document.path, document.body),
        { discard: true },
      ),
    )
    return documents.length
  })
