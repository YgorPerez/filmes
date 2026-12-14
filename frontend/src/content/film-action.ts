import type { FilmActionInput } from '#/content/catalog-inputs'
// What the film page's forms ask (`POST /filme/<id>/acao`, #473) and what
// the page hears back in its query: `?feito=<notice>` or `?erro=<refusal>`.
// Shared by the page and the server (`platform/film-actions.ts`), so nothing
// here imports the engine.

import { dayOf } from './watch-day'
import { oneOf, within } from './form-fields'

const FILM_ACTIONS = [
  'nota',
  'vetar',
  'remover-veto',
  'declarar',
  'quero-ver',
  'tirar-da-lista',
  'vez',
] as const

/** A Nota, a Veto on the film or one taken out, a Declarado about the
 * film, or the film put on her Lista do filmes or taken off it (#970). A
 * Nota that `replaces` her current one edits it in place, when it is in
 * her file; a Declarado that `replaces` one of hers edits it (#1542).
 * Já vi with no Nota and Já vi, mas reveria are only the swipe's (#1542).
 * A Declarado with no `reaction` is the misto: it weighs neither way, and
 * only the Nota counts. */
export type FilmAction =
  | { kind: 'rate'; rating: number; replaces?: string }
  | { kind: 'veto'; text: string }
  | { kind: 'unveto'; id: string }
  | {
      kind: 'state'
      text: string
      reaction: 'like' | 'dislike' | null
      replaces?: string
    }
  | { kind: 'want' }
  | { kind: 'unwant' }
  | ({ kind: 'watch'; id: string } & FilmWatch)

/** What she says of the watch of her Nota (#1742): the day (`today`, a
 * date, or null for "não lembro"), "já tinha visto", "o que achou" with
 * its spoiler, and "só eu". */
export type FilmWatch = {
  readonly watched: string | null
  readonly rewatch: boolean
  readonly text: string | null
  readonly spoiler: boolean
  readonly private: boolean
}

/** The day of a watch when the form leaves it blank. */
export const TODAY = 'today'

/** The longest "o que achou", in letters, as the Diário's Resenha. */
export const WATCH_TEXT_MAX = 20_000

/** The Veto's text when the form leaves it empty, as the Cartaz's Nunca
 * mais (#400); the Pessoa's Veto too (#1275). */
export const NEVER_AGAIN = 'nunca mais'

/** The sides of "Isso conta" (#1542): misto weighs neither way. */
export const STATEMENT_SIDES = ['a-favor', 'misto', 'contra'] as const
export type StatementSide = (typeof STATEMENT_SIDES)[number]

const SIDE_REACTIONS: Record<StatementSide, 'like' | 'dislike' | null> = {
  'a-favor': 'like',
  misto: null,
  contra: 'dislike',
}

/** Where "Isso conta" starts after a Nota (#1542): 6 or more is for the
 * film, 5 or less against it. */
export const sideOfRating = (rating: number): StatementSide =>
  rating >= 6 ? 'a-favor' : 'contra'

/** The side of a Declarado she already wrote. */
export const sideOfReaction = (
  reaction: 'love' | 'like' | 'dislike' | 'hate' | null,
): StatementSide =>
  reaction === null
    ? 'misto'
    : reaction === 'love' || reaction === 'like'
      ? 'a-favor'
      : 'contra'

/** A Nota this low offers the Veto of the film beside the Declarado
 * (#1542). */
export const VETO_OFFER_MAX = 3

const RATING = /^(?:[1-9]|10)$/
const FACT_ID = /^[a-z_]+:[\w-]+$/

type Reader = (form: FilmActionInput) => FilmAction | null

const READERS: Record<(typeof FILM_ACTIONS)[number], Reader> = {
  nota: (form) => {
    const rating = form.rating?.trim() || undefined
    const replaces = form.replaces?.trim() || undefined
    if (!rating || !RATING.test(rating)) return null
    if (replaces !== undefined && !FACT_ID.test(replaces)) return null
    return { kind: 'rate', rating: Number(rating), replaces }
  },
  vetar: (form) => ({
    kind: 'veto',
    text: form.text?.trim() || NEVER_AGAIN,
  }),
  'remover-veto': (form) => {
    const id = form.id?.trim() || undefined
    return id && FACT_ID.test(id) ? { kind: 'unveto', id } : null
  },
  declarar: (form) => {
    const text = form.text?.trim() || undefined
    const side = oneOf(STATEMENT_SIDES, form.side?.trim() || undefined)
    const replaces = form.replaces?.trim() || undefined
    if (!text || !side) return null
    if (replaces !== undefined && !FACT_ID.test(replaces)) return null
    return {
      kind: 'state',
      text,
      reaction: SIDE_REACTIONS[side],
      replaces,
    }
  },
  'quero-ver': () => ({ kind: 'want' }),
  'tirar-da-lista': () => ({ kind: 'unwant' }),
  vez: (form) => {
    const id = form.id?.trim() || undefined
    if (!id || !FACT_ID.test(id)) return null
    const typed = form.day?.trim() || undefined
    const day = typed === undefined ? TODAY : dayOf(typed)
    if (day === undefined) return null
    const text = form.thought?.trim() || null
    if (text !== null && text.length > WATCH_TEXT_MAX) return null
    return {
      kind: 'watch',
      id,
      watched: form.unknownDay === undefined ? day : null,
      rewatch: form.rewatch !== undefined,
      text,
      spoiler: text !== null && form.spoiler !== undefined,
      private: form.onlyMe !== undefined,
    }
  },
}

/** The form's action, or null when a field is missing or holds what the
 * page never sends. */
export function parseFilmAction(form: FilmActionInput): FilmAction | null {
  const kind = oneOf(FILM_ACTIONS, form.action?.trim() || undefined)
  return kind ? READERS[kind](form) : null
}

/** What happened, in `?feito=`. */
const FILM_NOTICES = [
  'nota',
  'vetado',
  'veto-removido',
  'declarado',
  // The day, the text or "só eu" of her watch changed (#1742).
  'vez',
  // On her Lista do filmes, or off it (#970).
  'na-lista',
  'fora-da-lista',
  // It was there already: nothing changed.
  'igual',
] as const
export type FilmNotice = (typeof FILM_NOTICES)[number]

/** Why not, in `?erro=`. */
const FILM_REFUSALS = [
  // A field is missing or holds what the page does not send.
  'pedido',
  // The Veto is not in her file any more (removed in another tab).
  'item',
  // The engine cannot run here, or failed in a way that passes.
  'indisponivel',
  // The engine failed in a way waiting does not fix (#258).
  'falha',
] as const
export type FilmRefusal = (typeof FILM_REFUSALS)[number]

const isFilmNotice = within(FILM_NOTICES)
const isFilmRefusal = within(FILM_REFUSALS)

/** The film page's query: what the last form did, or why not. */
export const filmSearch = (search: Record<string, unknown>) => ({
  feito: isFilmNotice(search.feito) ? search.feito : undefined,
  erro: isFilmRefusal(search.erro) ? search.erro : undefined,
})

/** Where the film page's forms post. */
export const filmActionPath = (film: string) =>
  `/filme/${encodeURIComponent(film)}/acao`

/** The Declarado a Já vi, mas reveria writes (the engine's `REWATCH_TEXT`,
 * #401): the page reads it to know the film is marked. */
export const REWATCH_STATEMENT = 'já vi, mas reveria'
