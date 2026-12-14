import type {
  NominateFromGalleryInput,
  MarkSeenInput,
  ToggleWatchlistInput,
} from '#/content/catalog-mutations'

// The Galeria's Indicação (#567, map #452): a poster's menu posts to
// `GALLERY_NOMINATE` the open Session (`sessao`) and the film (`filme`),
// and gets JSON back (`NominateAnswer`). With no open Session, the menu
// offers a new one like the film (`newSessionLike`). Client-safe.

export const GALLERY_NOMINATE = '/galeria/indicar'

/** An open Session where the logged-in Dono is a Presente: its day and
 * the names of the other Presentes. */
export interface NominationSession {
  readonly id: string
  readonly date: string
  readonly others: ReadonlyArray<string>
}

interface NominateRequest {
  readonly session: string
  readonly film: string
}

/** Why nothing was asked of the engine, or it failed: `sessao` is a
 * Session that is closed or that she is not in. */
type NominateFailure = 'pedido' | 'sessao' | 'indisponivel' | 'falha'

/** The film entered the Session (`entrou`) or was already on its list
 * (`na-lista`); the engine refused it and says why (`refused`); or it
 * failed. */
export type NominateAnswer =
  | { readonly nominated: 'entrou' | 'na-lista' }
  | { readonly refused: string }
  | { readonly error: NominateFailure }

/** The menu's form, or null for one the page never sends. */
export function parseNominate(
  form: NominateFromGalleryInput,
): NominateRequest | null {
  const session = form.session
  const film = form.film
  if (typeof film !== 'string' || !/^tt\d+$/.test(film)) return null
  if (typeof session !== 'string' || !/^[\w-]{1,80}$/.test(session)) return null
  return { session, film }
}

/** "Nova Sessão com este": the form with the Parecido filled (#473). */
export const newSessionLike = (film: string) =>
  `/sessoes/nova?parecido=${encodeURIComponent(film)}`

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

function saidOf(value: string | null): SeenSaid | null {
  if (value === 'sem') return 'seen'
  if (value === 'reveria') return 'rewatch'
  return value !== null && /^(10|[1-9])$/.test(value) ? Number(value) : null
}

const isToken = (value: unknown): value is UndoToken =>
  typeof value === 'string' && /^(seen|stated):[\w:-]{1,128}$/.test(value)

/** The strip's form, or null for one the page never sends. */
export function parseSeen(form: MarkSeenInput): SeenRequest | null {
  const tokens = form.undo
  if (tokens.length > 0)
    return tokens.length <= 2 && tokens.every(isToken)
      ? { kind: 'undo', tokens }
      : null
  const film = form.film ?? null
  const said = saidOf(form.rating ?? null)
  return film !== null && /^tt\d+$/.test(film) && said !== null
    ? { kind: 'mark', film, said }
    : null
}

// The Galeria's "Quero ver" (#566, map #452): the toggle in a poster's menu
// posts to `GALLERY_WATCHLIST` the film (`filme`) and whether it goes on
// her Lista do filmes (`lista`: `sim` or `nao`), and gets JSON back
// (`WatchlistAnswer`): the list the film is on now. Client-safe.

export const GALLERY_WATCHLIST = '/galeria/quero-ver'

export interface WatchlistRequest {
  readonly film: string
  /** On her Lista do filmes, or off it. */
  readonly on: boolean
}

/** Why the toggle wrote nothing: `importado` is a film only an imported
 * list has, removed at its service. */
export type WatchlistRefusal =
  | 'pedido'
  | 'alvo'
  | 'importado'
  | 'indisponivel'
  | 'falha'

/** The list the film is on now (`filmes`, or the imported service's
 * name; null for none), or why nothing was written. */
export type WatchlistAnswer =
  | { readonly watchlist: string | null }
  | { readonly error: WatchlistRefusal }

/** The toggle's form, or null for one the page never sends. */
export function parseWatchlist(
  form: ToggleWatchlistInput,
): WatchlistRequest | null {
  const film = form.film
  const on = form.on
  if (typeof film !== 'string' || !/^tt\d+$/.test(film)) return null
  if (on !== 'sim' && on !== 'nao') return null
  return { film, on: on === 'sim' }
}
