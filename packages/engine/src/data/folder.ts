// The documents of the git store: filmes-dados as a folder, each document a
// file at its relative path. The only module that touches the data folder
// with `node:fs`; everything else goes through `DataStore`.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { EnvironmentShape } from '../runtime/Environment.ts'

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/** Code point order, as Python sorts str and paths. */
const byCodePoint = (a: string, b: string): number => {
  const x = Array.from(a)
  const y = Array.from(b)
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = (x[i]?.codePointAt(0) ?? 0) - (y[i]?.codePointAt(0) ?? 0)
    if (d !== 0) return d
  }
  return x.length - y.length
}

/** A document's path, checked: relative, inside filmes-dados, with "/".
 * The empty path is filmes-dados itself. */
export const documentPath = (
  path: string,
): Effect.Effect<string, EngineError> =>
  Effect.suspend(() => {
    const clean = path === '' ? '' : posix.normalize(path)
    if (
      path.includes('\\') ||
      posix.isAbsolute(path) ||
      clean === '..' ||
      clean.startsWith('../')
    )
      return Effect.fail(
        engineError(
          'invalid_usage',
          `caminho fora do repo de dados: '${path}'`,
        ),
      )
    return Effect.succeed(clean === '.' ? '' : clean.replace(/\/$/, ''))
  })

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

/** Every file under `folder`, as paths relative to `root`, skipping git's
 * own folder. */
export const filesUnder = (root: string, folder: string): string[] => {
  const out: string[] = []
  const walk = (relative: string) => {
    for (const entry of readdirSync(join(root, relative), {
      withFileTypes: true,
    })) {
      const path = relative === '' ? entry.name : `${relative}/${entry.name}`
      if (entry.isDirectory()) {
        if (path !== '.git') walk(path)
      } else if (entry.isFile()) out.push(path)
    }
  }
  const start = join(root, folder)
  if (existsSync(start) && statSync(start).isDirectory()) walk(folder)
  return out.sort(byCodePoint)
}

/** The folder's documents, for `DataStore`. */
export const folderDocuments = (env: EnvironmentShape) => {
  /** The absolute file of a document path. */
  const locate = (path: string) =>
    Effect.gen(function* () {
      const clean = yield* documentPath(path)
      const root = yield* env.path('data')
      return clean === '' ? root : join(root, clean)
    })
  return {
    locate,
    fileVersion: (path: string) =>
      Effect.map(locate(path), (file) => {
        const stat = statSync(file, { bigint: true, throwIfNoEntry: false })
        return stat?.isFile() ? `${stat.dev}:${stat.ino}:${stat.ctimeNs}` : null
      }),
    ready: Effect.gen(function* () {
      const root = yield* env.path('data')
      if (
        !(yield* Effect.sync(
          () => existsSync(root) && statSync(root).isDirectory(),
        ))
      )
        return yield* engineError(
          'missing_data',
          `repo de dados não encontrado em ${root}`,
        )
    }),
    readBytes: (path: string) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync((): Uint8Array | null => {
          if (!isFile(file)) return null
          const bytes = readFileSync(file)
          return new Uint8Array(
            bytes.buffer,
            bytes.byteOffset,
            bytes.byteLength,
          )
        }),
      ),
    read: (path: string) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync(() =>
          isFile(file) ? utf8.decode(readFileSync(file)) : null,
        ),
      ),
    list: (prefix: string) =>
      Effect.gen(function* () {
        const folder = yield* documentPath(prefix)
        const root = yield* env.path('data')
        return yield* Effect.sync(() => filesUnder(root, folder))
      }),
    write: (path: string, content: string | Uint8Array) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync(() => {
          mkdirSync(dirname(file), { recursive: true })
          const temporary = `${file}.${process.pid}.tmp`
          try {
            writeFileSync(temporary, content)
            renameSync(temporary, file)
          } finally {
            rmSync(temporary, { force: true })
          }
        }),
      ),
    remove: (path: string) =>
      Effect.flatMap(locate(path), (file) =>
        Effect.sync(() => rmSync(file, { force: true })),
      ),
  }
}
