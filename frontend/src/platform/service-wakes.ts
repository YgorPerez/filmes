import type { WakeReason } from '@filmes/engine'

// When the connected services hear of what changed in the Finder (#4232). A change does not wait for them, and it does not go
// alone: the marks of one sitting go together. What a restart loses here goes when she next opens the Finder.

/** From the first change to the sync. */
const SOON_MS = 20_000
/** Between two syncs of a Pessoa that nobody asked for. */
const EVERY_MS = 2 * 60_000

interface SyncInput {
  readonly person: string
  readonly asked?: true
  readonly changed?: true
}

/** Runs `sync` for each Pessoa a little after what it is told, one at a time.
 * `sync` never rejects, and says when another one held her services. */
export function serviceWakes(
  sync: (input: SyncInput) => Promise<{ readonly busy: boolean }>,
) {
  const waiting = new Map<string, WakeReason>()
  const busyUntil = new Map<string, number>()

  const run = async (person: string) => {
    const why = waiting.get(person)!
    waiting.delete(person)
    // Until it ends, a new change waits for the next one.
    busyUntil.set(person, Date.now() + EVERY_MS)
    const { busy } = await sync(
      // A Sessão has just read hers, so only an asked one reads again; for a
      // change, a sync with nothing new to send reads nothing.
      why === 'session' ? { person, asked: true } : { person, changed: true },
    )
    busyUntil.set(person, Date.now() + EVERY_MS)
    if (busy) wake([person], why)
    setTimeout(() => {
      if ((busyUntil.get(person) ?? 0) <= Date.now()) busyUntil.delete(person)
    }, EVERY_MS).unref()
  }

  const wake = (people: readonly string[], why: WakeReason) => {
    for (const person of people) {
      const already = waiting.get(person)
      if (already !== 'session') waiting.set(person, why)
      if (already !== undefined) continue
      const after = Math.max(SOON_MS, (busyUntil.get(person) ?? 0) - Date.now())
      setTimeout(() => void run(person), after).unref()
    }
  }
  return wake
}
