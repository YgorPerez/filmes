import type { Edit } from '@filmes/finder/edits'
import type { Held } from './edits-database'

// What stands for IndexedDB in the unit tests, which have none: each call is one transaction, as in
// `edits-database.ts`, and gives copies. That file itself runs only in a browser, in `e2e/saved-edits.e2e.ts`.

const nothing = () => ({
  edits: new Map<string, Edit>(),
  moved: new Set<string>(),
  locked: undefined as string | undefined,
  /** Why the browser refuses to open it, to read it or to write in it. */
  refuses: {
    open: null as Error | null,
    read: null as Error | null,
    write: null as Error | null,
  },
  /** How many of the next transactions the browser aborts. */
  aborts: 0,
  /** The browser never answers. */
  silent: false,
})
let disk = nothing()

/** The disk of a new browser. */
export const newDisk = () => (disk = nothing())

function mayAbort() {
  if (disk.aborts > 0) {
    disk.aborts--
    throw new DOMException('', 'AbortError')
  }
}

async function write(change: () => void) {
  mayAbort()
  if (disk.refuses.write) throw disk.refuses.write
  change()
}
export async function openFakeEdits() {
  if (disk.silent) await new Promise(() => {})
  if (disk.refuses.open) throw disk.refuses.open
  return {
    read: async (): Promise<Held> => {
      mayAbort()
      if (disk.refuses.read) throw disk.refuses.read
      return structuredClone({
        rows: [...disk.edits.values()],
        moved: disk.moved,
        locked: disk.locked,
      })
    },
    adopt: (rows: ReadonlyMap<string, Edit>, locked?: string) =>
      write(() => {
        for (const [id, row] of rows) {
          if (disk.moved.has(id)) continue
          disk.moved.add(id)
          disk.edits.set(id, structuredClone(row))
        }
        if (locked) disk.locked = locked
      }),
    change: (
      put: readonly Edit[],
      drop: readonly string[],
      moved: readonly string[],
    ) =>
      write(() => {
        for (const row of put) disk.edits.set(row.id, structuredClone(row))
        for (const id of drop) disk.edits.delete(id)
        for (const id of moved) disk.moved.add(id)
      }),
    lock: (person?: string) => write(() => (disk.locked = person)),
  }
}
