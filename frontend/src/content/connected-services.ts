// The addresses of the connected services after Trakt (#4193): the page of each, and where it posts and comes back to.
// Client-safe.

export const SIMKL_PATH = '/simkl'
export const SIMKL_CONNECT = '/simkl/conectar'
export const SIMKL_CALLBACK = '/simkl/retorno'
export const SIMKL_DISCONNECT = '/simkl/desconectar'
export const SIMKL_READ = '/simkl/ler'

const ERRORS = ['simkl', 'consentimento', 'apagar'] as const
/** `apagar`: she disconnected, and what came from there is still here. */
export type SimklError = (typeof ERRORS)[number]
export const isSimklError = (value: unknown): value is SimklError =>
  (ERRORS as readonly unknown[]).includes(value)
