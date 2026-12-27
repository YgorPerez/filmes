// The manifest of the pinned dumps (`config/catalog-versions.json`), for the
// scripts that run beside a secret and so do not load the engine, which writes
// it (`catalog/dumps.ts`).
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

/** One pinned dump. */
type Dump = { sha256: string; bytes: number; date: string }

/** The pinned dumps, by their file's name. */
export type Dumps = Record<string, Dump>

export function dumpsOf(manifest: string): Dumps {
  const { dumps } = JSON.parse(manifest) as { dumps?: Dumps }
  if (typeof dumps !== 'object' || dumps === null)
    throw new Error('The manifest pins no dumps.')
  return dumps
}
