import type { ShowActionInput } from '#/content/catalog-mutations'
// Continuar assistindo (#520): the forms that mark a Pessoa's episodes
// (`POST /series/marcar`) and what the page hears back in its query. Shared
// by the pages and the server (`platform/show-progress.ts`), so nothing here
// imports the engine.

import { oneOf } from './form-fields'
import { personPath, titlePath } from './paths'

/** Where the title page (#529) lists a show's seasons: a marking made
 * there comes back to it. */
export const SEASONS_ANCHOR = 'temporadas'

/** Where every marking form posts. */
export const SHOW_MARK_PATH = '/series/marcar'

const EPISODE = /^tt\d+$/
const WHERE = ['inicio', 'pessoa', 'titulo'] as const

/** The page a form comes back to: the home, her page, or the show's
 * title page (#529). */
export type ShowFormWhere = (typeof WHERE)[number]

/** What a marking form asks: every episode of the show up to `upTo` (with
 * `now`, "Vi": the one she just watched, dated today), or taking out the
 * ones a marking just marked (the undo). Whose list it is the form says
 * apart: a Pessoa's (`ShowAction`) or a Casa's (#526, its address). */
export type ShowMarking =
  | { kind: 'mark'; show: string; upTo: string; now: boolean }
  | { kind: 'undo'; show: string; episodes: string[] }

/** A marking of a Pessoa's list. */
export type ShowAction = ShowMarking & { person: string }

/** The form's marking, or null when a field is missing or wrong. */
export function parseShowMarking(form: ShowActionInput): ShowMarking | null {
  const show = form.show?.trim() || undefined
  if (!show || !EPISODE.test(show)) return null
  if (form.action?.trim() === 'desfazer') {
    const episodes = [
      ...new Set(form.episodes.map((value) => value.trim()).filter(Boolean)),
    ]
    return episodes.length > 0 && episodes.every((e) => EPISODE.test(e))
      ? { kind: 'undo', show, episodes }
      : null
  }
  const upTo = form.upTo?.trim() || undefined
  return upTo && EPISODE.test(upTo)
    ? {
        kind: 'mark',
        show,
        upTo,
        now: form.now?.trim() === 'sim',
      }
    : null
}

/** The form's action on her list, or null when a field is missing or
 * wrong. */
export function parseShowAction(form: ShowActionInput): ShowAction | null {
  const person = form.person?.trim() || undefined
  const marking = parseShowMarking(form)
  return person && marking ? { ...marking, person } : null
}

/** The page the form names (`voltar`); her page by default. */
export const whereOf = (form: ShowActionInput): ShowFormWhere =>
  oneOf(WHERE, form.back?.trim() || undefined) ?? 'pessoa'

/** The address of the page a form comes back to. */
export const showPagePath = (
  where: ShowFormWhere,
  person: string,
  self: boolean,
  show: string,
) => {
  if (where === 'inicio') return '/'
  return where === 'titulo' ? titlePath(show, 'show') : personPath(person, self)
}

/** What the last marking did, as the query says it. */
export type ShowDone =
  | { kind: 'marked'; show: string; episodes: string[] }
  | { kind: 'undone'; show: string }
  | { kind: 'refused'; show: string }

const RESULTS = ['marcado', 'desfeito', 'recusado'] as const

/** The query a marking comes back with: `serie`, `resultado` and, for a
 * marking, the episodes it marked (`marcados`), which its undo takes out. */
export function showDoneQuery(done: ShowDone): Record<string, string> {
  const result = {
    marked: 'marcado',
    undone: 'desfeito',
    refused: 'recusado',
  } as const
  return {
    serie: done.show,
    resultado: result[done.kind],
    ...(done.kind === 'marked' && { marcados: done.episodes.join(',') }),
  }
}

/** The query's part a page with the list keeps (`validateSearch`); every
 * key optional, so a link to the page needs none. */
export type ShowSearch = {
  serie?: string
  resultado?: (typeof RESULTS)[number]
  marcados?: string
}

export const showSearch = (search: Record<string, unknown>): ShowSearch => ({
  serie:
    typeof search.serie === 'string' && EPISODE.test(search.serie)
      ? search.serie
      : undefined,
  resultado: oneOf(
    RESULTS,
    typeof search.resultado === 'string' ? search.resultado : undefined,
  ),
  marcados:
    typeof search.marcados === 'string' &&
    /^(?:tt\d+(?:,tt\d+)*)?$/.test(search.marcados)
      ? search.marcados
      : undefined,
})

/** `showSearch` read back as what happened; undefined for none. */
export function readShowDone(search: ShowSearch): ShowDone | undefined {
  const { serie: show, resultado, marcados } = search
  if (show === undefined || resultado === undefined) return undefined
  if (resultado === 'desfeito') return { kind: 'undone', show }
  if (resultado === 'recusado') return { kind: 'refused', show }
  return {
    kind: 'marked',
    show,
    episodes: marcados ? marcados.split(',') : [],
  }
}
