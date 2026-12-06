// `data:import` (#477): the migration of filmes-dados into users.sqlite.
// Every file git tracks in the work tree goes into `documents` byte for
// byte, in one transaction whose `changes` row names the HEAD it came from.
// It refuses a work tree with anything uncommitted (what is not in a commit
// would be lost to the backup), a store that already has documents, and any
// store but the sqlite one.

import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Effect } from 'effect'
import { Environment } from '../runtime/Environment.ts'
import { engineError } from '../runtime/EngineError.ts'
import { DataStore, ENGINE_AUTHOR } from './DataStore.ts'
import { git, runGit } from './git.ts'

export interface DataImported {
  /** How many documents came in. */
  readonly files: number
  /** The commit of filmes-dados they came from. */
  readonly head: string
}

/** The store must be users.sqlite, for `data:import` and `data:export`. */
export const sqliteStoreOnly = (operation: string) =>
  Effect.flatMap(Environment, (env) =>
    env.dataStore === 'sqlite'
      ? Effect.void
      : Effect.fail(
          engineError(
            'invalid_usage',
            `${operation} trabalha sobre o users.sqlite: rode com FILMES_DATA_STORE=sqlite`,
          ),
        ),
  )

/** The root of the work tree at `folder`, which must be its top. */
const workTree = (folder: string) =>
  Effect.gen(function* () {
    const top = yield* runGit(folder, ['rev-parse', '--show-toplevel'])
    if (top.code !== 0 || resolve(top.stdout.trim()) !== resolve(folder))
      return yield* engineError(
        'invalid_usage',
        `${folder} não é a raiz de um repositório git`,
      )
    const dirty = (yield* git(folder, [
      'status',
      '--porcelain',
      '--untracked-files=all',
    ]))
      .split('\n')
      .filter((line) => line !== '')
    if (dirty.length > 0)
      return yield* engineError(
        'invalid_usage',
        `${folder} tem mudanças fora de um commit: ${dirty.slice(0, 5).join(', ')}`,
      )
  })

/** The tracked files, each a regular file (a symlink or a submodule has no
 * bytes of its own to copy). */
const trackedFiles = (folder: string) =>
  Effect.gen(function* () {
    const entries = (yield* git(folder, ['ls-files', '--stage', '-z']))
      .split('\0')
      .filter((entry) => entry !== '')
    const paths: string[] = []
    for (const entry of entries) {
      const [info = '', path = ''] = entry.split('\t')
      if (!info.startsWith('100'))
        return yield* engineError(
          'invalid_data',
          `${path} não é um arquivo comum e não cabe no users.sqlite`,
        )
      paths.push(path)
    }
    return paths
  })

/** Copies the work tree at `folder` into the empty users.sqlite. */
export const importData = (folder: string) =>
  Effect.gen(function* () {
    yield* sqliteStoreOnly('data:import')
    const root = resolve(folder)
    yield* workTree(root)
    const head = (yield* git(root, ['rev-parse', 'HEAD'])).trim()
    const paths = yield* trackedFiles(root)
    const store = yield* DataStore
    if ((yield* store.list('')).length > 0)
      return yield* engineError(
        'invalid_usage',
        `${yield* store.locate('')} já tem documentos: o import só entra num users.sqlite vazio`,
      )
    yield* store.transactionFiles(
      {
        author: ENGINE_AUTHOR,
        message: `imported from filmes-dados ${head}`,
      },
      () =>
        Effect.forEach(
          paths,
          (path) =>
            Effect.flatMap(
              Effect.sync(() => readFileSync(join(root, path))),
              (bytes) => store.write(path, bytes),
            ),
          { discard: true },
        ),
    )
    return { files: paths.length, head } satisfies DataImported
  })
