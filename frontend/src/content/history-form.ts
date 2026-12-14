// What the Histórico's forms post (`POST /historico/enviar`, #1743, map
// #1740) and what the page hears back in its query: `?feito=` what was
// done, or `?erro=` why not, and `?aviso=` when a change kept here did not
// reach Trakt. An app watch (`origem=app`) is edited or removed by its
// fato_id, and so is a watch her connected Trakt gave (`origem=trakt`,
// #1745: only its day and Nota); a Diário entry (`origem=diario`), until
// #1744 moves them into the app's watches, by its id. Shared by the page and the
// server (`platform/history.ts`), so nothing here imports the engine.

import { dayOf, isDiaryId } from './diary-form'
import { WATCH_TEXT_MAX } from './film-action'
import { field, oneOf, within } from './form-fields'

export const HISTORY_PATH = '/historico'
export const HISTORY_SEND_PATH = `${HISTORY_PATH}/enviar`

/** Where an editable watch lives: her file's `## Já vistos`, a Diário
 * entry, or her connected Trakt (#1745). */
export const HISTORY_ORIGINS = ['app', 'diario', 'trakt'] as const
export type HistoryOrigin = (typeof HISTORY_ORIGINS)[number]

/** What the edit says of the watch; every field is sent, the form coming
 * prefilled. */
export type HistoryFields = {
  /** `YYYY-MM-DD`; `null` for "não lembro"; absent when the day field
   * came blank, which keeps the day. */
  readonly watched?: string | null
  /** From 1 to 10; `null` takes the Nota out. */
  readonly rating: number | null
  readonly rewatch: boolean
  readonly text: string | null
  readonly spoiler: boolean
  readonly private: boolean
}

export type HistoryPost =
  | {
      kind: 'edit'
      origin: HistoryOrigin
      id: string
      fields: HistoryFields
    }
  | { kind: 'remove'; origin: HistoryOrigin; id: string }

const FACT_ID = /^[a-z_]+:[\w-]+$/
const RATING = /^(?:[1-9]|10)$/

const idOf = (origin: HistoryOrigin, id: string | undefined) =>
  id !== undefined && (origin === 'diario' ? isDiaryId(id) : FACT_ID.test(id))
    ? id
    : undefined

function fieldsOf(form: FormData): HistoryFields | null {
  const typed = field(form, 'dia')
  const day = typed === undefined ? undefined : dayOf(typed)
  if (typed !== undefined && day === undefined) return null
  const rating = field(form, 'nota')
  if (rating !== undefined && !RATING.test(rating)) return null
  const text = field(form, 'achou') ?? null
  if (text !== null && text.length > WATCH_TEXT_MAX) return null
  return {
    ...(form.get('nao-lembro') !== null
      ? { watched: null }
      : day !== undefined && { watched: day }),
    rating: rating === undefined ? null : Number(rating),
    rewatch: form.get('revisto') !== null,
    text,
    spoiler: text !== null && form.get('spoiler') !== null,
    private: form.get('so-eu') !== null,
  }
}

/** The post, or null when a field holds what the page never sends. */
export function parseHistoryForm(form: FormData): HistoryPost | null {
  const origin = oneOf(HISTORY_ORIGINS, field(form, 'origem'))
  if (!origin) return null
  const id = idOf(origin, field(form, 'id'))
  if (id === undefined) return null
  switch (form.get('acao')) {
    case 'editar': {
      const fields = fieldsOf(form)
      return fields === null ? null : { kind: 'edit', origin, id, fields }
    }
    case 'apagar':
      return { kind: 'remove', origin, id }
    default:
      return null
  }
}

/** What went through, in `?feito=`. */
const HISTORY_NOTICES = ['editado', 'apagado'] as const
export type HistoryNotice = (typeof HISTORY_NOTICES)[number]
export const isHistoryNotice = within(HISTORY_NOTICES)

/** Why not, in `?erro=`. */
const HISTORY_REFUSALS = [
  // A field holds what the engine refuses: a day still to come, say.
  'pedido',
  // The watch is gone, or not hers to change.
  'alvo',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type HistoryRefusal = (typeof HISTORY_REFUSALS)[number]
export const isHistoryRefusal = within(HISTORY_REFUSALS)

/** Why a change kept here did not reach Trakt, in `?aviso=` (#1745):
 * Trakt refused her grant (`reconectar`), or failed, did not take it or
 * did not know the film (`trakt`). */
const HISTORY_WARNINGS = ['trakt', 'reconectar'] as const
export type HistoryWarning = (typeof HISTORY_WARNINGS)[number]
export const isHistoryWarning = within(HISTORY_WARNINGS)

/** The origin of an editable item, by its source; none for an import's
 * other than Trakt's. */
export const originOf = (kind: string): HistoryOrigin | null =>
  kind === 'app'
    ? 'app'
    : kind === 'diary'
      ? 'diario'
      : kind === 'trakt'
        ? 'trakt'
        : null

/** The id a form names for the item: the fato_id of an app watch, the
 * Diário entry's id of one it leads. */
export const formIdOf = (item: { id: string; target: string }) =>
  item.target.startsWith('diary:')
    ? item.target.slice('diary:'.length)
    : item.id
