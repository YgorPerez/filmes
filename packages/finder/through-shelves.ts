import type { ShelfData } from './client.ts'

type Page = {
  kind?: string
  chooser?: { person: string }
  shelf?: ShelfData
}

/** `screen` with `change` on each of the shelves of `person` it has (#4230):
 * its own, and those of the pages under it, which it goes back to. The same
 * one when nothing changed. */
export function throughShelves<S extends object>(
  screen: S,
  person: string,
  change: (shelf: ShelfData) => ShelfData,
): S {
  const page = screen as Page & Record<string, unknown>
  const next: Record<string, unknown> = {}
  for (const link of ['back', 'from', 'menu']) {
    const under = page[link]
    if (!(under instanceof Object && 'kind' in under)) continue
    const changed = throughShelves(under, person, change)
    if (changed !== under) next[link] = changed
  }
  const { kind, chooser, shelf } = page
  if (kind === 'shelf' && shelf && chooser?.person === person) {
    const changed = change(shelf)
    if (changed !== shelf) next.shelf = changed
  }
  return Object.keys(next).length ? { ...screen, ...next } : screen
}
