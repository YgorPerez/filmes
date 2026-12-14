import { within } from './form-fields'

export const MY_LISTS = '/listas'

/** Her editor of the Lista. */
export const listEditorPath = (id: string) =>
  `${MY_LISTS}/${encodeURIComponent(id)}`

/** The Lista as anyone sees it, under her Perfil. */
export const publicListPath = (handle: string, id: string) =>
  `/u/${encodeURIComponent(handle)}/lista/${encodeURIComponent(id)}`

/** What a post did, in `?feito=`. */
const LIST_DONE = ['criada', 'salva', 'copiada', 'excluida'] as const
export type ListDone = (typeof LIST_DONE)[number]

/** Why a post was refused, in `?erro=`. */
const LIST_REFUSALS = [
  'titulo',
  'longo',
  'muitos',
  'filme',
  'falha',
  'indisponivel',
] as const
export type ListRefusal = (typeof LIST_REFUSALS)[number]

export const listDone = (value: unknown): ListDone | undefined =>
  within(LIST_DONE)(value) ? value : undefined

export const listRefusal = (value: unknown): ListRefusal | undefined =>
  within(LIST_REFUSALS)(value) ? value : undefined

/** A film on the editor: what it posts and what it shows. */
export type EditorItem = {
  readonly film: string
  readonly title: string
  readonly year: number | null
  readonly note: string
}

/** The films with the one at `index` moved `by` places (-1 up, 1 down);
 * the same films past either end. */
export function moved<T>(items: readonly T[], index: number, by: -1 | 1) {
  const to = index + by
  if (index < 0 || index >= items.length || to < 0 || to >= items.length)
    return [...items]
  const next = [...items]
  const [item] = next.splice(index, 1)
  next.splice(to, 0, item!)
  return next
}

/** The films with the one at `from` dropped at `to` (a drag). */
export function dropped<T>(items: readonly T[], from: number, to: number) {
  if (from === to || from < 0 || from >= items.length) return [...items]
  const next = [...items]
  const [item] = next.splice(from, 1)
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item!)
  return next
}
