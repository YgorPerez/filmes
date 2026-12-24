// Every test's temporary folder comes from here, and leaves with the test
// (#2682): `temp/no-bare-mkdtemp` (`frontend/lint/no-bare-mkdtemp.ts`)
// refuses a `mkdtemp` of a test's own.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vite-plus/test'

/** A new folder in the system's temporary folder, removed when the test
 * ends, passing or failing. Vitest runs these cleanups last first: an engine
 * opened after its folder closes before the folder goes. Outside a test, at
 * the top of a file or of a `describe`, pass `afterAll`. */
export function tempFolder(
  prefix: string,
  onCleanup: (dispose: () => void) => void = onTestFinished,
): string {
  const folder = mkdtempSync(join(tmpdir(), `${prefix}-`))
  onCleanup(() => {
    try {
      rmSync(folder, { recursive: true, force: true })
    } catch (error) {
      // Windows does not delete a database a pool still holds open.
      if (process.platform !== 'win32') throw error
    }
  })
  return folder
}
