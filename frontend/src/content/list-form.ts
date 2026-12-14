import type { MutationFields } from '#/content/form-fields'
import { within } from './form-fields'

// The addresses and the forms of the Listas' screens (#596, map #459): hers
// at `/listas`, the editor at `/listas/<id>` and the public page at
// `/u/<handle>/lista/<id>`, and how the editor's form reads. Client-safe:
// the pages and the server both use it.

export const MY_LISTS = '/listas'

/** Her editor of the Lista. */
export const listEditorPath = (id: string) =>
  `${MY_LISTS}/${encodeURIComponent(id)}`

/** The Lista as anyone sees it, under her Perfil. */
export const publicListPath = (handle: string, id: string) =>
  `/u/${encodeURIComponent(handle)}/lista/${encodeURIComponent(id)}`

/** Where the forms post. */
export const LIST_ACTIONS = {
  create: '/lista/criar',
  save: '/lista/salvar',
  remove: '/lista/excluir',
  clone: '/lista/clonar',
} as const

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

/** A button of a film's row before the JavaScript: `mover=<i>:cima` or
 * `<i>:baixo`, `tirar=<i>`. Each sends the whole form, which the server
 * saves with the move. */
type RowAction =
  | { readonly move: number; readonly by: -1 | 1 }
  | { readonly remove: number }

function rowAction(form: MutationFields): RowAction | null {
  const move = form.get('mover')
  if (typeof move === 'string') {
    const [at, way] = move.split(':')
    const index = Number(at)
    if (Number.isInteger(index) && (way === 'cima' || way === 'baixo'))
      return { move: index, by: way === 'cima' ? -1 : 1 }
  }
  const remove = Number(form.get('tirar') ?? Number.NaN)
  return Number.isInteger(remove) ? { remove } : null
}

/** The films and notes the form holds (`filme` and `nota`, in order),
 * with the row's action done. */
export function formItems(form: MutationFields) {
  const notes = form.getAll('nota')
  let items = form
    .getAll('filme')
    .map((film, index) => ({
      film: typeof film === 'string' ? film.trim() : '',
      note: typeof notes[index] === 'string' ? notes[index] : '',
    }))
    .filter((item) => item.film !== '')
  const action = rowAction(form)
  if (action && 'move' in action) items = moved(items, action.move, action.by)
  else if (action) items = items.filter((_, i) => i !== action.remove)
  return { items, moved: action !== null }
}
