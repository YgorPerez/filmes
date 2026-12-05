// A file to import that comes from outside filmes-dados: a path on the
// command line, or, online, the upload's bytes.

import { existsSync, readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { Effect } from 'effect'
import { engineError, type EngineError } from '../runtime/EngineError.ts'

/** A file someone sends to an import. */
export interface Upload {
  /** Its name, without the folder. */
  readonly original: string
  readonly content: Buffer
}

/** Reads a file to import from a path (the CLI's `--letterboxd <zip>`);
 * a missing one is `missing_file`. Online, the upload's bytes come
 * instead. */
export const readUpload = (path: string): Effect.Effect<Upload, EngineError> =>
  Effect.suspend(() =>
    existsSync(path)
      ? Effect.sync(() => ({
          original: basename(path),
          content: readFileSync(path),
        }))
      : Effect.fail(
          engineError('missing_file', `arquivo não encontrado: ${path}`),
        ),
  )
