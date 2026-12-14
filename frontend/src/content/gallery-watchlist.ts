import type { ToggleWatchlistInput } from '#/content/catalog-inputs'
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
