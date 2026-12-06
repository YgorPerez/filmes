// Only `src/data/` touches filmes-dados (#463): everything else reads and
// writes it through `DataStore`, so the store can change under the codecs.
// The guard reads the engine's, the MCP server's and the app's source; the
// app asks the engine even who may log in (#464).

import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import { ROOT } from '../paths.ts'

const SOURCES = [
  'packages/engine/src',
  'packages/mcp-server/src',
  'frontend/src',
]
const DATA = 'packages/engine/src/data/'
const APP = 'frontend/src/'

const sourceFiles = (folder: string): string[] =>
  readdirSync(join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() &&
        /\.tsx?$/.test(entry.name) &&
        !/\.test\.tsx?$/.test(entry.name),
    )
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)))

/** Why a source file breaks the rule, or null. In the app, the folder's
 * variable beside `node:fs` is a read of it too. */
const dataFolderAccess = (text: string, app = false): string | null => {
  if (/\.path\(\s*['"]data['"]\s*\)/.test(text)) return "reads env.path('data')"
  const fs = /from 'node:fs(\/promises)?'/.test(text)
  if (fs && /\blocate\(/.test(text))
    return 'imports node:fs beside a DataStore location'
  if (app && fs && /\b(DATA_REPO_PATH|FILMES_DADOS)\b/.test(text))
    return 'imports node:fs beside the data folder variable'
  return null
}

describe('the data folder guard', () => {
  test('no source outside src/data/ touches filmes-dados', () => {
    const offenders = SOURCES.flatMap(sourceFiles)
      .filter((file) => !file.startsWith(DATA))
      .flatMap((file) => {
        const why = dataFolderAccess(
          readFileSync(join(ROOT, file), 'utf8'),
          file.startsWith(APP),
        )
        return why === null ? [] : [`${file}: ${why}`]
      })
    expect(offenders).toEqual([])
  })

  test('catches the folder read from the environment and fs beside a location', () => {
    expect(
      dataFolderAccess("const root = yield* env.path('data')"),
    ).not.toBeNull()
    expect(
      dataFolderAccess(
        "import { rmSync } from 'node:fs'\nconst f = yield* store.locate(p)",
      ),
    ).not.toBeNull()
    expect(
      dataFolderAccess(
        "import { readdirSync } from 'node:fs'\nreaddirSync(env.DATA_REPO_PATH)",
        true,
      ),
    ).not.toBeNull()
    expect(dataFolderAccess("const db = yield* env.path('database')")).toBe(
      null,
    )
  })
})
