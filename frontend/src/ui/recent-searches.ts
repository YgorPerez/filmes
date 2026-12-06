// The top bar box's last searches and opened films (#659), kept in this
// browser's localStorage only: a convenience, never sent to the server.
// Storage that throws or is missing (a private window, the T3 Code frame)
// keeps nothing, and the box searches as before. Code, not a piece.

import { openStorage } from './billboard-marks'
import type { SearchItem } from './search-items'

const KEY = 'filmes:buscas-recentes'
/** How many the box offers. */
const RECENT_MAX = 8

const isItem = (value: unknown): value is SearchItem =>
  typeof value === 'object' &&
  value !== null &&
  ['key', 'href', 'title', 'meta'].every(
    (field) => typeof (value as Record<string, unknown>)[field] === 'string',
  )

/** An item as kept, the year and the original title (#471) null when an
 * older one has none. */
const withTitle = (item: SearchItem): SearchItem => ({
  ...item,
  year: typeof item.year === 'number' ? item.year : null,
  original: typeof item.original === 'string' ? item.original : null,
})

/** The remembered ones, the newest first; none when nothing is kept. */
export function readRecent(): SearchItem[] {
  try {
    const kept: unknown = JSON.parse(openStorage()?.getItem(KEY) ?? '[]')
    return Array.isArray(kept)
      ? kept.filter(isItem).slice(0, RECENT_MAX).map(withTitle)
      : []
  } catch {
    return []
  }
}

/** Puts `item` first (once: the same address only moves up), keeping the
 * last `RECENT_MAX`. */
export function remember(item: SearchItem): void {
  const kept = [
    item,
    ...readRecent().filter((old) => old.href !== item.href),
  ].slice(0, RECENT_MAX)
  try {
    openStorage()?.setItem(KEY, JSON.stringify(kept))
  } catch {
    // Full or blocked: the list is only a convenience.
  }
}

/** "Limpar": forgets them all. */
export function forgetRecent(): void {
  openStorage()?.removeItem(KEY)
}
