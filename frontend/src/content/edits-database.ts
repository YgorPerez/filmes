import { openDB, type DBSchema } from 'idb'
import type { Edit } from '@filmes/finder/edits'

// Where the browser keeps the queue of offline edits (#3491). localStorage may take seconds to reach the disk, and a
// browser closed before that loses the edit. Here every write is one transaction with strict durability: it ends once
// the disk has it, whole. What the queue does with it is `edits.ts`'s.

interface EditsSchema extends DBSchema {
  /** By the edit's id. */
  edits: { key: string; value: Edit }
  /** The ids that localStorage had. It may bring one back after the browser is killed, sent or discarded since, so it
   * no longer speaks for them. */
  moved: { key: string; value: true }
  /** Whose edits wait for her to sign in again. */
  locked: { key: 'person'; value: string }
}

export type Held = {
  rows: Edit[]
  moved: ReadonlySet<string>
  locked: string | undefined
}

const STRICT = { durability: 'strict' } as const

/** Rejects where the browser refuses it. `lost` is called when the connection
 * is gone, and the next use opens another. */
export async function openEdits(lost: () => void) {
  const db = await openDB<EditsSchema>('finder-edits', 1, {
    upgrade(fresh) {
      fresh.createObjectStore('edits')
      fresh.createObjectStore('moved')
      fresh.createObjectStore('locked')
    },
    // A later version of the site, in another tab, changes the stores.
    blocking() {
      db.close()
      lost()
    },
    terminated: lost,
  })
  return {
    async read(): Promise<Held> {
      const tx = db.transaction(['edits', 'moved', 'locked'])
      const [rows, moved, locked] = await Promise.all([
        tx.objectStore('edits').getAll(),
        tx.objectStore('moved').getAllKeys(),
        tx.objectStore('locked').get('person'),
      ])
      return { rows, moved: new Set(moved), locked }
    },
    /** Takes what localStorage has, each id once. */
    async adopt(rows: ReadonlyMap<string, Edit>, locked?: string) {
      const tx = db.transaction(
        ['edits', 'moved', 'locked'],
        'readwrite',
        STRICT,
      )
      const moved = tx.objectStore('moved')
      const known = new Set(await moved.getAllKeys())
      const writes: Promise<unknown>[] = []
      for (const [id, row] of rows)
        if (!known.has(id))
          writes.push(moved.put(true, id), tx.objectStore('edits').put(row, id))
      if (locked) writes.push(tx.objectStore('locked').put(locked, 'person'))
      await Promise.all([...writes, tx.done])
    },
    async change(
      put: readonly Edit[],
      drop: readonly string[],
      moved: readonly string[],
    ) {
      const tx = db.transaction(['edits', 'moved'], 'readwrite', STRICT)
      const edits = tx.objectStore('edits')
      await Promise.all([
        ...put.map((row) => edits.put(row, row.id)),
        ...drop.map((id) => edits.delete(id)),
        ...moved.map((id) => tx.objectStore('moved').put(true, id)),
        tx.done,
      ])
    },
    async lock(person?: string) {
      const tx = db.transaction('locked', 'readwrite', STRICT)
      await Promise.all([
        person ? tx.store.put(person, 'person') : tx.store.delete('person'),
        tx.done,
      ])
    },
  }
}
