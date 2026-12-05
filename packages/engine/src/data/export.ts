// `data:export` (#477, and the nightly export of #480): users.sqlite back
// to a filmes-dados tree. Each document is written at its path, byte for
// byte; a file the store no longer has is removed, with the folders it
// leaves empty; `.git` is never touched. The documents are read inside one
// transaction, so the tree is the store at one moment even while the app
// writes (a transaction that changes nothing records no `changes` row).
//
// The folder must be missing, empty, or a git work tree: the export removes
// what the store lacks, and never does that to an unrelated folder.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Effect } from 'effect'
import { engineError } from '../runtime/EngineError.ts'
import { DataStore, ENGINE_AUTHOR } from './DataStore.ts'
import { filesUnder } from './folder.ts'
import { sqliteStoreOnly } from './import.ts'

export interface DataExported {
  /** How many documents the tree has. */
  readonly files: number
  /** How many files changed or came in. */
  readonly written: number
  /** How many files were removed. */
  readonly removed: number
}

const mayExportTo = (root: string) =>
  !existsSync(root) ||
  existsSync(join(root, '.git')) ||
  readdirSync(root).length === 0

/** Removes the folders under `root` that are left empty, but `.git`. */
const removeEmptyFolders = (root: string, relative = ''): boolean => {
  let empty = true
  for (const entry of readdirSync(join(root, relative), {
    withFileTypes: true,
  })) {
    const path = relative === '' ? entry.name : `${relative}/${entry.name}`
    if (
      entry.isDirectory() &&
      path !== '.git' &&
      removeEmptyFolders(root, path)
    )
      rmdirSync(join(root, path))
    else empty = false
  }
  return empty
}

/** Writes `bytes` at `file` unless it already has them. */
const writeIfChanged = (file: string, bytes: Uint8Array): boolean => {
  if (existsSync(file) && readFileSync(file).equals(bytes)) return false
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
  return true
}

/** The documents of users.sqlite, at one moment, by path. */
const snapshot = Effect.gen(function* () {
  const store = yield* DataStore
  return yield* store.transactionFiles(
    { author: ENGINE_AUTHOR, message: 'export' },
    () =>
      Effect.gen(function* () {
        const documents = new Map<string, Uint8Array>()
        for (const path of yield* store.list('')) {
          const bytes = yield* store.readBytes(path)
          if (bytes !== null) documents.set(path, bytes)
        }
        return documents
      }),
  )
})

/** Writes users.sqlite as a tree at `folder`. */
export const exportData = (folder: string) =>
  Effect.gen(function* () {
    yield* sqliteStoreOnly('data:export')
    const root = resolve(folder)
    if (!(yield* Effect.sync(() => mayExportTo(root))))
      return yield* engineError(
        'invalid_usage',
        `${root} tem arquivos e não é um repositório git: o export só escreve numa pasta vazia ou no filmes-dados`,
      )
    const documents = yield* snapshot
    return yield* Effect.sync((): DataExported => {
      mkdirSync(root, { recursive: true })
      const stale = filesUnder(root, '').filter((path) => !documents.has(path))
      for (const path of stale) rmSync(join(root, path))
      removeEmptyFolders(root)
      let written = 0
      for (const [path, bytes] of documents)
        if (writeIfChanged(join(root, path), bytes)) written++
      return { files: documents.size, written, removed: stale.length }
    })
  })
