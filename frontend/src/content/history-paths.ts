// The addresses of the Diário that a route needs before its screen, so they load on every page.

/** Her Diário (#2983); `/historico` leads here. */
export const HISTORY_PATH = '/diario'

/** The public page of a watch of her Histórico (#1743), by its id or by
 * the id of the Diário entry it was (#1744), or of an import day (#1747). */
export const historyWatchPath = (handle: string, id: string) =>
  `/u/${encodeURIComponent(handle)}/historico/${encodeURIComponent(id)}`
