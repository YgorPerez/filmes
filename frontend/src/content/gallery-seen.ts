import type { MutationFields } from '#/content/form-fields'
// The Galeria's one-tap Já vi (#562, map #452): the strip on a poster posts
// to `GALLERY_SEEN` the film (`filme`) and what she says of it (`nota`: 1
// to 10, `sem` for "Vi, sem nota", `reveria` for "Já vi, mas reveria"), or
// the Fatos "Desfazer" takes back (`desfazer`, each `seen:<id>` or
// `stated:<id>`), and gets JSON back (`SeenAnswer`). The strip needs the
// script, as the rating mode's does (#569). Client-safe.

export const GALLERY_SEEN = '/galeria/ja-vi'

/** What she says of the film: a Nota, seen without one, or a Reveria. */
export type SeenSaid = number | 'seen' | 'rewatch'

/** One Fato "Desfazer" takes back: a Já visto or the Reveria's Declarado. */
export type UndoToken = `${'seen' | 'stated'}:${string}`

export type SeenRequest =
  | { readonly kind: 'mark'; readonly film: string; readonly said: SeenSaid }
  | { readonly kind: 'undo'; readonly tokens: readonly UndoToken[] }

/** Why a Já vi was not written. */
export type SeenRefusal = 'pedido' | 'alvo' | 'indisponivel' | 'falha'

/** The JSON answer: the poster's stamp (null when undone) and what
 * "Desfazer" takes back, or why nothing was written. */
export type SeenAnswer =
  | {
      readonly mark: number | 'seen' | null
      readonly undo: readonly UndoToken[]
    }
  | { readonly error: SeenRefusal }

const field = (form: MutationFields, name: string) => {
  const value = form.get(name)
  return typeof value === 'string' ? value : null
}

function saidOf(value: string | null): SeenSaid | null {
  if (value === 'sem') return 'seen'
  if (value === 'reveria') return 'rewatch'
  return value !== null && /^(10|[1-9])$/.test(value) ? Number(value) : null
}

const isToken = (value: unknown): value is UndoToken =>
  typeof value === 'string' && /^(seen|stated):[\w:-]{1,128}$/.test(value)

/** The strip's form, or null for one the page never sends. */
export function parseSeen(form: MutationFields): SeenRequest | null {
  const tokens = form.getAll('desfazer')
  if (tokens.length > 0)
    return tokens.length <= 2 && tokens.every(isToken)
      ? { kind: 'undo', tokens }
      : null
  const film = field(form, 'filme')
  const said = saidOf(field(form, 'nota'))
  return film !== null && /^tt\d+$/.test(film) && said !== null
    ? { kind: 'mark', film, said }
    : null
}
