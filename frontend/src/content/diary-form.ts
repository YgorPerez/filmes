import type { MutationFields } from '#/content/form-fields'
// What the Diário's forms post (`POST /diario/enviar`, #593) and what the
// page hears back in its query: `?feito=` what was done, or `?erro=` why
// not. Shared by the page and the server (`platform/diary.ts`), so nothing
// here imports the engine.

import { field, within } from './form-fields'

/** What an entry says, as the engine takes it (`diaryAdd`, `diaryEdit`). */
export type DiaryFields = {
  /** `YYYY-MM-DD`; `null` when she does not remember; absent for today on
   * a new entry and for no change on an edit. */
  readonly watched?: string | null
  readonly rating: number | null
  readonly rewatched: boolean
  readonly writeup: string | null
  readonly spoiler: boolean
  readonly visibility: 'public' | 'private'
}

/** One post of the Diário: register a film, edit an entry, remove one. The
 * page she was on comes back with the answer. */
export type DiaryPost =
  | { kind: 'add'; film: string; page: number; fields: DiaryFields }
  | { kind: 'edit'; id: string; page: number; fields: DiaryFields }
  | { kind: 'remove'; id: string; page: number }

const FILM = /^tt\d+$/
const DAY = /^\d{4}-\d{2}-\d{2}$/
/** The day as the form shows it (#923): dd/mm/aaaa, whatever the
 * browser's language, not the browser's own date field. */
const BR_DAY = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/

/** A day of the calendar, `YYYY-MM-DD`, from dd/mm/aaaa or ISO; undefined
 * when it is neither or no such day (31/02). */
function dayOf(text: string): string | undefined {
  const br = BR_DAY.exec(text)
  const iso = br
    ? `${br[3]}-${br[2]?.padStart(2, '0')}-${br[1]?.padStart(2, '0')}`
    : text
  if (!DAY.test(iso)) return undefined
  const date = new Date(`${iso}T00:00:00Z`)
  return date.toISOString().slice(0, 10) === iso ? iso : undefined
}

/** `YYYY-MM-DD` as the form shows it: dd/mm/aaaa. */
export const brDay = (iso: string): string => {
  const [year, month, day] = iso.split('-')
  return `${day}/${month}/${year}`
}
const RATING = /^(?:[1-9]|10)\/10$/

/** Entries on a page of her Diário. */
export const DIARY_PAGE_SIZE = 20

/** Her Diário's page, with an entry's form open (`editar`). */
export const diaryHref = ({
  page = 1,
  editing,
}: {
  page?: number
  editing?: string
}): string => {
  const query = new URLSearchParams()
  if (editing) query.set('editar', editing)
  if (page > 1) query.set('pagina', String(page))
  const text = query.toString()
  return `/diario${text ? `?${text}` : ''}${editing ? `#entrada-${editing}` : ''}`
}

/** An entry's id: the day it was written and a number. */
export const isDiaryId = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}-\d+$/.test(value)

/** The page of her entries, from `?pagina=`: 1 and up. */
export const diaryPage = (value: unknown): number | undefined => {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^[1-9]\d{0,4}$/.test(text)
    ? Number(text)
    : undefined
}

function fieldsOf(form: MutationFields): DiaryFields | null {
  const typed = field(form, 'data')
  const day = typed === undefined ? undefined : dayOf(typed)
  const rating = field(form, 'nota')
  if (typed !== undefined && day === undefined) return null
  if (rating !== undefined && !RATING.test(rating)) return null
  return {
    watched: form.get('nao-lembro') === 'sim' ? null : day,
    rating: rating === undefined ? null : Number(rating.split('/')[0]),
    rewatched: form.get('revisao') === 'sim',
    writeup: field(form, 'resenha') ?? null,
    spoiler: form.get('spoiler') === 'sim',
    visibility: form.get('visibilidade') === 'privada' ? 'private' : 'public',
  }
}

/** The post, or null when a field holds what the page never sends. */
export function parseDiaryForm(form: MutationFields): DiaryPost | null {
  const page = diaryPage(field(form, 'pagina')) ?? 1
  const film = field(form, 'filme')
  const id = field(form, 'id')
  switch (form.get('acao')) {
    case 'registrar': {
      const fields = fieldsOf(form)
      if (film === undefined || !FILM.test(film) || fields === null) return null
      return { kind: 'add', film, page, fields }
    }
    case 'editar': {
      const fields = fieldsOf(form)
      if (!isDiaryId(id) || fields === null) return null
      return { kind: 'edit', id, page, fields }
    }
    case 'apagar':
      return isDiaryId(id) ? { kind: 'remove', id, page } : null
    default:
      return null
  }
}

/** What went through, in `?feito=`. */
const DIARY_NOTICES = ['registrado', 'editado', 'apagado'] as const
export type DiaryNotice = (typeof DIARY_NOTICES)[number]
export const isDiaryNotice = within(DIARY_NOTICES)

/** Why not, in `?erro=`. */
const DIARY_REFUSALS = [
  // A field holds what the engine refuses: a day still to come, say.
  'pedido',
  // The film is not in the Catálogo, or the entry is gone.
  'alvo',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type DiaryRefusal = (typeof DIARY_REFUSALS)[number]
export const isDiaryRefusal = within(DIARY_REFUSALS)
