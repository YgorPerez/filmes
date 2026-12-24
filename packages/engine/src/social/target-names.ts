// The names of the targets that point at a Pessoa's Histórico, kept apart from the finders (`targets.ts`) so the Histórico
// can name its items without importing what reads them. `seen:beto.tt0000001` is a watched mark (#1678, map #1676): one
// target per Pessoa and film whatever marks it (an import, a Nota, a Sessão), so a re-import or a new Nota keeps its
// Curtidas and comments. `imports:olga.letterboxd.2023-03-12` is the day of one import in her Histórico (#1747, map #1740):
// the watches the import brought for that day, one item of the Feed. The day is `r<day>` for the ones without a day,
// gathered by the day they entered. The Feed gathers more than a day since #2960 and names only its blocks,
// `watches:olga.semana-2026-11-16` (`watch-blocks.ts`); an import day keeps its page, its Curtidas and comments.

/** The target of her watched mark of `film`. */
export const watchedTarget = (handle: string, film: string) =>
  `seen:${handle}.${film}`

const SEEN = /^seen:([0-9a-z-]+)\.([0-9a-z]+)$/

/** The Pessoa and the film of a watched mark's target, or `null`. */
export const watchedTargetParts = (
  target: string,
): { readonly handle: string; readonly film: string } | null => {
  const match = SEEN.exec(target)
  return match === null
    ? null
    : { handle: match[1] ?? '', film: match[2] ?? '' }
}

/** An import day's id: the source's kind and the day (`r<day>` for the watches without one, by the day they entered). */
export const IMPORT_DAY_ID = /^[a-z]+\.r?\d{4}-\d{2}-\d{2}$/

/** The target of her import day `id`. */
export const importDayTarget = (handle: string, id: string) =>
  `imports:${handle}.${id}`

const IMPORTS = /^imports:([0-9a-z-]+)\.([a-z]+\.r?\d{4}-\d{2}-\d{2})$/

/** The Pessoa and the day of an import day's target, or `null`. */
export const importDayTargetParts = (
  target: string,
): { readonly handle: string; readonly id: string } | null => {
  const match = IMPORTS.exec(target)
  return match === null ? null : { handle: match[1] ?? '', id: match[2] ?? '' }
}

/** A Feed block's id (`watch-blocks.ts`): an import of hers, or a week. */
export const BLOCK_ID = /^(?:semana|import-[a-z]+)-\d{4}-\d{2}-\d{2}$/

/** The target of her Feed block `id`. */
export const blockTarget = (handle: string, id: string) =>
  `watches:${handle}.${id}`

/** The Pessoa and the block of a Feed block's target, or `null`. */
export const blockTargetParts = (
  target: string,
): { readonly handle: string; readonly id: string } | null => {
  const match = /^watches:([0-9a-z-]+)\.([0-9a-z-]+)$/.exec(target)
  const [, handle, id] = match ?? []
  return handle === undefined || id === undefined || !BLOCK_ID.test(id)
    ? null
    : { handle, id }
}

/** The Pessoa whose Histórico the target points at, or `null`. */
export const historyTargetOwner = (target: string): string | null =>
  watchedTargetParts(target)?.handle ??
  importDayTargetParts(target)?.handle ??
  blockTargetParts(target)?.handle ??
  null
