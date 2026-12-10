// What the film page's forms ask (`POST /filme/<id>/acao`, #473) and what
// the page hears back in its query: `?feito=<notice>` or `?erro=<refusal>`.
// Shared by the page and the server (`platform/film-actions.ts`), so nothing
// here imports the engine.

import { field, oneOf, within } from './form-fields'

const FILM_ACTIONS = [
  'nota',
  'visto',
  'reveria',
  'vetar',
  'remover-veto',
  'declarar',
  'quero-ver',
  'tirar-da-lista',
] as const

/** A Nota, a Já vi, a Já vi mas reveria, a Veto on the film or one taken
 * out, a Declarado about the film, or the film put on her Lista do filmes
 * or taken off it (#970). A Nota that `replaces` her current
 * one edits it in place, when it is in her file. */
export type FilmAction =
  | { kind: 'rate'; rating: number; replaces?: string }
  | { kind: 'seen' }
  | { kind: 'rewatch' }
  | { kind: 'veto'; text: string }
  | { kind: 'unveto'; id: string }
  | { kind: 'state'; text: string; reaction: 'like' | 'dislike' }
  | { kind: 'want' }
  | { kind: 'unwant' }

/** The Veto's text when the form leaves it empty, as the Cartaz's Nunca
 * mais (#400); the Pessoa's Veto too (#1275). */
export const NEVER_AGAIN = 'nunca mais'

const RATING = /^(?:[1-9]|10)$/
const FACT_ID = /^[a-z_]+:[\w-]+$/

type Reader = (form: FormData) => FilmAction | null

const READERS: Record<(typeof FILM_ACTIONS)[number], Reader> = {
  nota: (form) => {
    const rating = field(form, 'nota')
    const replaces = field(form, 'substitui')
    if (!rating || !RATING.test(rating)) return null
    if (replaces !== undefined && !FACT_ID.test(replaces)) return null
    return { kind: 'rate', rating: Number(rating), replaces }
  },
  visto: () => ({ kind: 'seen' }),
  reveria: () => ({ kind: 'rewatch' }),
  vetar: (form) => ({
    kind: 'veto',
    text: field(form, 'texto') ?? NEVER_AGAIN,
  }),
  'remover-veto': (form) => {
    const id = field(form, 'id')
    return id && FACT_ID.test(id) ? { kind: 'unveto', id } : null
  },
  declarar: (form) => {
    const text = field(form, 'texto')
    const side = oneOf(['a-favor', 'contra'] as const, field(form, 'lado'))
    if (!text || !side) return null
    return {
      kind: 'state',
      text,
      reaction: side === 'a-favor' ? 'like' : 'dislike',
    }
  },
  'quero-ver': () => ({ kind: 'want' }),
  'tirar-da-lista': () => ({ kind: 'unwant' }),
}

/** The form's action, or null when a field is missing or holds what the
 * page never sends. */
export function parseFilmAction(form: FormData): FilmAction | null {
  const kind = oneOf(FILM_ACTIONS, field(form, 'acao'))
  return kind ? READERS[kind](form) : null
}

/** What happened, in `?feito=`. */
const FILM_NOTICES = [
  'nota',
  'visto',
  'reveria',
  'vetado',
  'veto-removido',
  'declarado',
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
