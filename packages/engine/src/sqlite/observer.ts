import type { DatabaseSync } from 'node:sqlite'

// Test seam. Instrument only connections opened inside a measurement.
// Production keeps native statements, including on every pool/cache hit.
interface Observer {
  opened(database: 'filmes' | 'users' | 'auth', db: DatabaseSync): void
  gitFork(): void
}

export let observer: Observer | undefined

export async function withObserver<A>(
  listener: Observer,
  run: () => Promise<A>,
): Promise<A> {
  if (observer) throw new Error('Overlapping SQLite measurements')
  observer = listener
  try {
    return await run()
  } finally {
    observer = undefined
  }
}
